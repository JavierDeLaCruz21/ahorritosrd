import type { Prisma } from '@prisma/client';
import {
  twoFactorEnableSchema,
  twoFactorReauthSchema,
  twoFactorRecoveryCodeSchema,
  twoFactorVerifySchema,
  type TwoFactorRecoveryCodesResponse,
  type TwoFactorSetupResponse,
  type TwoFactorStatusResponse,
  type TwoFactorVerifyResponse,
} from '@ahorritosrd/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { TWO_FACTOR_COOKIE_NAME } from '../env';
import { AppError, conflict, unauthorized } from '../errors';
import { createSession, hashToken, setSessionCookie, verifyPassword } from '../lib/auth';
import { sanitizeReturnTo } from '../lib/google';
import { parseWith } from '../lib/http';
import { buildSessionResponse } from '../lib/session';
import { clearTwoFactorChallengeCookie, isReauthFresh } from '../lib/two-factor';
import {
  TWO_FACTOR_ALGORITHM,
  TWO_FACTOR_DIGITS,
  TWO_FACTOR_ISSUER,
  TWO_FACTOR_PERIOD_SECONDS,
  TWO_FACTOR_WINDOW_STEPS,
  buildOtpauthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  isRecoveryCodeFormat,
  parseTotpEncryptionKey,
  verifyRecoveryCode,
  verifyTotpCode,
} from '../lib/totp';

const AUTH_RATE_LIMIT = { rateLimit: { max: 20, timeWindow: '1 minute' } } as const;
const TWO_FACTOR_VERIFY_RATE_LIMIT = { rateLimit: { max: 15, timeWindow: '1 minute' } } as const;

type ChallengeWithUser = Prisma.TwoFactorChallengeGetPayload<{ include: { user: true } }>;
type LoginTxFailure = 'replay' | 'recovery_used' | 'challenge';

class LoginTransactionError extends Error {
  readonly kind: LoginTxFailure;

  constructor(kind: LoginTxFailure) {
    super(kind);
    this.name = 'LoginTransactionError';
    this.kind = kind;
  }
}

function audit(
  request: FastifyRequest,
  event: string,
  userId: string,
  extra: Record<string, unknown> = {},
): void {
  request.log.info({ audit: event, userId, ...extra }, event);
}

export async function twoFactorRoutes(app: FastifyInstance): Promise<void> {
  const { prisma, config } = app;
  const encryptionKey = parseTotpEncryptionKey(config.totpEncryptionKey);

  async function requireReauth(request: FastifyRequest, currentPassword?: string): Promise<void> {
    const auth = request.auth;
    if (!auth) throw unauthorized();

    if (currentPassword !== undefined) {
      if (!auth.user.passwordHash) {
        throw new AppError(
          400,
          'PASSWORD_NOT_SET',
          'Tu cuenta entra con Google; verifica tu identidad con Google para continuar.',
        );
      }
      const valid = await verifyPassword(auth.user.passwordHash, currentPassword);
      if (!valid) {
        throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'La contraseña actual no es correcta.');
      }
      const now = new Date();
      await prisma.session.update({
        where: { id: auth.sessionId },
        data: { reauthenticatedAt: now },
      });
      auth.reauthenticatedAt = now;
      return;
    }

    if (isReauthFresh(auth.reauthenticatedAt)) return;
    const message = auth.user.passwordHash
      ? 'Confirma tu contraseña actual para continuar.'
      : 'Verifica tu identidad con Google para continuar.';
    throw new AppError(403, 'REAUTH_REQUIRED', message);
  }

  function decryptStoredSecret(request: FastifyRequest, ciphertext: string): string {
    try {
      return decryptTotpSecret(ciphertext, encryptionKey);
    } catch (error) {
      request.log.error({ err: error }, 'No se pudo descifrar el secreto TOTP');
      throw new AppError(
        500,
        'TWO_FACTOR_UNAVAILABLE',
        'No pudimos verificar el código en este momento. Intenta más tarde.',
      );
    }
  }

  async function loadChallenge(
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<ChallengeWithUser> {
    const token = request.cookies[TWO_FACTOR_COOKIE_NAME];
    if (!token) {
      throw new AppError(
        401,
        'TWO_FACTOR_CHALLENGE_EXPIRED',
        'La verificación en dos pasos expiró. Inicia sesión de nuevo.',
      );
    }

    const challenge = await prisma.twoFactorChallenge.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: true },
    });
    if (!challenge) {
      clearTwoFactorChallengeCookie(reply, config);
      throw new AppError(
        401,
        'TWO_FACTOR_CHALLENGE_INVALID',
        'La verificación en dos pasos no es válida. Inicia sesión de nuevo.',
      );
    }

    if (challenge.expiresAt.getTime() <= Date.now()) {
      await prisma.twoFactorChallenge
        .deleteMany({ where: { id: challenge.id } })
        .catch(() => undefined);
      clearTwoFactorChallengeCookie(reply, config);
      throw new AppError(
        401,
        'TWO_FACTOR_CHALLENGE_EXPIRED',
        'La verificación en dos pasos expiró. Inicia sesión de nuevo.',
      );
    }

    if (challenge.attempts >= challenge.maxAttempts) {
      await prisma.twoFactorChallenge
        .deleteMany({ where: { id: challenge.id } })
        .catch(() => undefined);
      clearTwoFactorChallengeCookie(reply, config);
      throw new AppError(
        429,
        'TWO_FACTOR_TOO_MANY_ATTEMPTS',
        'Demasiados intentos fallidos. Inicia sesión de nuevo.',
      );
    }

    if (!challenge.user.twoFactorEnabledAt) {
      await prisma.twoFactorChallenge
        .deleteMany({ where: { id: challenge.id } })
        .catch(() => undefined);
      clearTwoFactorChallengeCookie(reply, config);
      throw new AppError(
        401,
        'TWO_FACTOR_CHALLENGE_INVALID',
        'La verificación en dos pasos ya no está activa para esta cuenta.',
      );
    }
    if (!challenge.user.twoFactorSecretCiphertext) {
      request.log.error(
        { userId: challenge.userId },
        'Usuario con 2FA activo sin secreto TOTP almacenado',
      );
      throw new AppError(
        500,
        'TWO_FACTOR_UNAVAILABLE',
        'No pudimos verificar el código en este momento. Intenta más tarde.',
      );
    }
    return challenge;
  }

  async function failAttempt(
    request: FastifyRequest,
    reply: FastifyReply,
    challenge: ChallengeWithUser,
    code: string,
    detail: string,
  ): Promise<never> {
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.twoFactorChallenge.updateMany({
        where: { id: challenge.id, attempts: { lt: challenge.maxAttempts } },
        data: { attempts: { increment: 1 } },
      });
      if (updated.count === 0) return { locked: true as const };
      const row = await tx.twoFactorChallenge.findUnique({
        where: { id: challenge.id },
        select: { attempts: true, maxAttempts: true },
      });
      if (!row || row.attempts >= row.maxAttempts) {
        await tx.twoFactorChallenge.deleteMany({ where: { id: challenge.id } });
        return { locked: true as const };
      }
      return { locked: false as const, remaining: row.maxAttempts - row.attempts };
    });

    audit(request, '2fa.verify_failed', challenge.userId, {
      reason: code,
      remaining: result.locked ? 0 : result.remaining,
    });

    if (result.locked) {
      clearTwoFactorChallengeCookie(reply, config);
      throw new AppError(
        429,
        'TWO_FACTOR_TOO_MANY_ATTEMPTS',
        'Demasiados intentos fallidos. Inicia sesión de nuevo.',
      );
    }
    throw new AppError(
      401,
      code,
      `${detail} ${result.remaining === 1 ? 'Te queda 1 intento.' : `Te quedan ${result.remaining} intentos.`}`,
    );
  }

  async function completeChallenge(
    request: FastifyRequest,
    reply: FastifyReply,
    challenge: ChallengeWithUser,
    consume: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<TwoFactorVerifyResponse> {
    const previousToken = request.cookies[config.cookieName];
    let sessionToken: string;
    try {
      const session = await prisma.$transaction(async (tx) => {
        await consume(tx);
        const consumed = await tx.twoFactorChallenge.deleteMany({
          where: { id: challenge.id },
        });
        if (consumed.count !== 1) throw new LoginTransactionError('challenge');
        if (previousToken) {
          await tx.session.deleteMany({ where: { tokenHash: hashToken(previousToken) } });
        }
        return createSession(tx, challenge.userId, request.headers['user-agent'], config);
      });
      sessionToken = session.token;
    } catch (error) {
      if (error instanceof LoginTransactionError) {
        if (error.kind === 'replay') {
          return failAttempt(
            request,
            reply,
            challenge,
            'INVALID_TWO_FACTOR_CODE',
            'Ese código ya fue utilizado. Espera al siguiente código e inténtalo de nuevo.',
          );
        }
        if (error.kind === 'recovery_used') {
          return failAttempt(
            request,
            reply,
            challenge,
            'INVALID_RECOVERY_CODE',
            'Ese código de recuperación ya fue utilizado.',
          );
        }
        clearTwoFactorChallengeCookie(reply, config);
        throw new AppError(
          401,
          'TWO_FACTOR_CHALLENGE_INVALID',
          'La verificación en dos pasos no es válida. Inicia sesión de nuevo.',
        );
      }
      throw error;
    }

    setSessionCookie(reply, config, sessionToken);
    clearTwoFactorChallengeCookie(reply, config);
    const body = await buildSessionResponse(prisma, challenge.userId);
    if (challenge.returnTo === null) return body;
    return { ...body, returnTo: sanitizeReturnTo(challenge.returnTo) };
  }

  // POST /api/v1/auth/2fa/verify — completa el login con un código TOTP.
  app.post('/auth/2fa/verify', { config: TWO_FACTOR_VERIFY_RATE_LIMIT }, async (request, reply) => {
    const input = parseWith(twoFactorVerifySchema, request.body);
    const challenge = await loadChallenge(request, reply);
    const secret = decryptStoredSecret(request, challenge.user.twoFactorSecretCiphertext as string);
    const matchedStep = verifyTotpCode(
      secret,
      input.code,
      Date.now(),
      TWO_FACTOR_WINDOW_STEPS,
      TWO_FACTOR_DIGITS,
    );
    if (matchedStep === null) {
      return failAttempt(
        request,
        reply,
        challenge,
        'INVALID_TWO_FACTOR_CODE',
        'Código incorrecto. Revisa la hora de tu dispositivo e inténtalo de nuevo.',
      );
    }

    const body = await completeChallenge(request, reply, challenge, async (tx) => {
      const updated = await tx.user.updateMany({
        where: {
          id: challenge.userId,
          OR: [{ twoFactorLastUsedStep: null }, { twoFactorLastUsedStep: { lt: matchedStep } }],
        },
        data: { twoFactorLastUsedStep: matchedStep },
      });
      if (updated.count !== 1) throw new LoginTransactionError('replay');
    });
    audit(request, '2fa.verified', challenge.userId, { method: 'totp' });
    return reply.send(body);
  });

  // POST /api/v1/auth/2fa/verify-recovery — completa el login con un código de recuperación.
  app.post(
    '/auth/2fa/verify-recovery',
    { config: TWO_FACTOR_VERIFY_RATE_LIMIT },
    async (request, reply) => {
      const input = parseWith(twoFactorRecoveryCodeSchema, request.body);
      const challenge = await loadChallenge(request, reply);
      if (!isRecoveryCodeFormat(input.code)) {
        return failAttempt(
          request,
          reply,
          challenge,
          'INVALID_RECOVERY_CODE',
          'Código de recuperación inválido o ya utilizado.',
        );
      }

      const codes = await prisma.recoveryCode.findMany({
        where: { userId: challenge.userId, usedAt: null },
        select: { id: true, codeHash: true },
        orderBy: { createdAt: 'asc' },
      });
      let matchedId: string | null = null;
      for (const item of codes) {
        if (await verifyRecoveryCode(item.codeHash, input.code)) {
          matchedId = item.id;
          break;
        }
      }
      if (matchedId === null) {
        return failAttempt(
          request,
          reply,
          challenge,
          'INVALID_RECOVERY_CODE',
          'Código de recuperación inválido o ya utilizado.',
        );
      }

      const recoveryCodeId = matchedId;
      const body = await completeChallenge(request, reply, challenge, async (tx) => {
        const used = await tx.recoveryCode.updateMany({
          where: { id: recoveryCodeId, userId: challenge.userId, usedAt: null },
          data: { usedAt: new Date() },
        });
        if (used.count !== 1) throw new LoginTransactionError('recovery_used');
      });
      audit(request, '2fa.verified', challenge.userId, { method: 'recovery' });
      return reply.send(body);
    },
  );

  // POST /api/v1/auth/2fa/cancel — descarta el desafío actual (volver al login).
  app.post('/auth/2fa/cancel', async (request, reply) => {
    const token = request.cookies[TWO_FACTOR_COOKIE_NAME];
    if (token) {
      await prisma.twoFactorChallenge.deleteMany({ where: { tokenHash: hashToken(token) } });
    }
    clearTwoFactorChallengeCookie(reply, config);
    return reply.status(204).send();
  });

  // GET /api/v1/auth/2fa/status
  app.get('/auth/2fa/status', { preHandler: app.requireAuth }, async (request, reply) => {
    const auth = request.auth!;
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: auth.user.id },
      select: { twoFactorEnabledAt: true },
    });
    const enabled = user.twoFactorEnabledAt !== null;
    const recoveryCodesRemaining = enabled
      ? await prisma.recoveryCode.count({
          where: { userId: auth.user.id, usedAt: null },
        })
      : 0;
    const body: TwoFactorStatusResponse = {
      enabled,
      enabledAt: user.twoFactorEnabledAt?.toISOString() ?? null,
      recoveryCodesRemaining,
    };
    return reply.send(body);
  });

  // POST /api/v1/auth/2fa/setup — re-autentica y genera un secreto pendiente de confirmar.
  app.post(
    '/auth/2fa/setup',
    { preHandler: app.requireAuth, config: AUTH_RATE_LIMIT },
    async (request, reply) => {
      const input = parseWith(twoFactorReauthSchema, request.body ?? {});
      const auth = request.auth!;
      const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
      if (user.twoFactorEnabledAt) {
        throw conflict(
          'La verificación en dos pasos ya está activada.',
          'TWO_FACTOR_ALREADY_ENABLED',
        );
      }
      await requireReauth(request, input.currentPassword);

      const secret = generateTotpSecret();
      const encrypted = encryptTotpSecret(secret, encryptionKey);
      await prisma.$transaction([
        prisma.twoFactorChallenge.deleteMany({ where: { userId: user.id } }),
        prisma.recoveryCode.deleteMany({ where: { userId: user.id } }),
        prisma.user.update({
          where: { id: user.id },
          data: {
            twoFactorSecretCiphertext: encrypted,
            twoFactorEnabledAt: null,
            twoFactorLastUsedStep: null,
          },
        }),
      ]);
      audit(request, '2fa.setup_started', user.id);

      const body: TwoFactorSetupResponse = {
        secret,
        otpauthUri: buildOtpauthUri(user.email, secret),
        accountName: user.email,
        issuer: TWO_FACTOR_ISSUER,
        algorithm: TWO_FACTOR_ALGORITHM,
        digits: TWO_FACTOR_DIGITS,
        period: TWO_FACTOR_PERIOD_SECONDS,
      };
      return reply.send(body);
    },
  );

  // POST /api/v1/auth/2fa/enable — confirma el primer código y entrega los de recuperación.
  app.post(
    '/auth/2fa/enable',
    { preHandler: app.requireAuth, config: AUTH_RATE_LIMIT },
    async (request, reply) => {
      const input = parseWith(twoFactorEnableSchema, request.body);
      const auth = request.auth!;
      const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
      if (user.twoFactorEnabledAt) {
        throw conflict(
          'La verificación en dos pasos ya está activada.',
          'TWO_FACTOR_ALREADY_ENABLED',
        );
      }
      if (!user.twoFactorSecretCiphertext) {
        throw conflict(
          'Primero inicia la configuración de la verificación en dos pasos.',
          'TWO_FACTOR_SETUP_REQUIRED',
        );
      }
      await requireReauth(request);
      const secret = decryptStoredSecret(request, user.twoFactorSecretCiphertext);
      const matchedStep = verifyTotpCode(
        secret,
        input.code,
        Date.now(),
        TWO_FACTOR_WINDOW_STEPS,
        TWO_FACTOR_DIGITS,
      );
      if (matchedStep === null) {
        throw new AppError(
          400,
          'INVALID_TWO_FACTOR_CODE',
          'El código no es válido. Revisa la hora de tu dispositivo e inténtalo de nuevo.',
        );
      }

      const recoveryCodes = generateRecoveryCodes();
      const hashes = await Promise.all(recoveryCodes.map((code) => hashRecoveryCode(code)));
      const now = new Date();
      await prisma.$transaction(async (tx) => {
        const updated = await tx.user.updateMany({
          where: {
            id: user.id,
            twoFactorEnabledAt: null,
            twoFactorSecretCiphertext: user.twoFactorSecretCiphertext,
          },
          data: {
            twoFactorEnabledAt: now,
            twoFactorLastUsedStep: matchedStep,
          },
        });
        if (updated.count !== 1) {
          throw conflict(
            'La verificación en dos pasos ya está activada.',
            'TWO_FACTOR_ALREADY_ENABLED',
          );
        }
        await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
        await tx.recoveryCode.createMany({
          data: hashes.map((codeHash) => ({ userId: user.id, codeHash })),
        });
      });
      audit(request, '2fa.enabled', user.id);

      const body: TwoFactorRecoveryCodesResponse = { recoveryCodes };
      return reply.send(body);
    },
  );

  // POST /api/v1/auth/2fa/disable — re-autentica, borra secreto y códigos.
  app.post(
    '/auth/2fa/disable',
    { preHandler: app.requireAuth, config: AUTH_RATE_LIMIT },
    async (request, reply) => {
      const input = parseWith(twoFactorReauthSchema, request.body ?? {});
      const auth = request.auth!;
      await requireReauth(request, input.currentPassword);
      await prisma.$transaction([
        prisma.recoveryCode.deleteMany({ where: { userId: auth.user.id } }),
        prisma.twoFactorChallenge.deleteMany({ where: { userId: auth.user.id } }),
        prisma.user.update({
          where: { id: auth.user.id },
          data: {
            twoFactorSecretCiphertext: null,
            twoFactorEnabledAt: null,
            twoFactorLastUsedStep: null,
          },
        }),
      ]);
      clearTwoFactorChallengeCookie(reply, config);
      audit(request, '2fa.disabled', auth.user.id);
      return reply.send({ enabled: false });
    },
  );

  // POST /api/v1/auth/2fa/recovery-codes/regenerate — re-autentica y reemplaza los códigos.
  app.post(
    '/auth/2fa/recovery-codes/regenerate',
    { preHandler: app.requireAuth, config: AUTH_RATE_LIMIT },
    async (request, reply) => {
      const input = parseWith(twoFactorReauthSchema, request.body ?? {});
      const auth = request.auth!;
      await requireReauth(request, input.currentPassword);
      const user = await prisma.user.findUniqueOrThrow({
        where: { id: auth.user.id },
        select: { twoFactorEnabledAt: true },
      });
      if (!user.twoFactorEnabledAt) {
        throw conflict('La verificación en dos pasos no está activada.', 'TWO_FACTOR_NOT_ENABLED');
      }
      const recoveryCodes = generateRecoveryCodes();
      const hashes = await Promise.all(recoveryCodes.map((code) => hashRecoveryCode(code)));
      await prisma.$transaction([
        prisma.recoveryCode.deleteMany({ where: { userId: auth.user.id } }),
        prisma.recoveryCode.createMany({
          data: hashes.map((codeHash) => ({ userId: auth.user.id, codeHash })),
        }),
      ]);
      audit(request, '2fa.recovery_codes_regenerated', auth.user.id);
      const body: TwoFactorRecoveryCodesResponse = { recoveryCodes };
      return reply.send(body);
    },
  );
}
