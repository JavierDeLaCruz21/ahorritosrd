import { Prisma } from '@prisma/client';
import {
  DEFAULT_CATEGORIES,
  changePasswordSchema,
  loginSchema,
  registerSchema,
  type AuthProvidersResponse,
  type SessionResponse,
  type TwoFactorRequiredResponse,
} from '@ahorritosrd/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { GOOGLE_STATE_COOKIE_NAME, TWO_FACTOR_COOKIE_NAME } from '../env';
import { AppError, conflict } from '../errors';
import {
  clearSessionCookie,
  createSession,
  getDummyHash,
  hashPassword,
  hashToken,
  setSessionCookie,
  verifyPassword,
} from '../lib/auth';
import {
  buildGoogleAuthUrl,
  clearGoogleStateCookie,
  createGoogleAuthRequest,
  decodeGoogleState,
  encodeGoogleState,
  exchangeGoogleCode,
  fetchGoogleProfile,
  getGoogleSettings,
  isGoogleRedirectUriSupported,
  resolveWebOrigin,
  sanitizeReturnTo,
  setGoogleStateCookie,
  statesMatch,
  type GoogleProfile,
} from '../lib/google';
import { parseWith } from '../lib/http';
import { toProfileDTO, toUserDTO } from '../lib/mappers';
import { buildSessionResponse } from '../lib/session';
import { TWO_FACTOR_CHALLENGE_TTL_SECONDS } from '../lib/totp';
import { clearTwoFactorChallengeCookie, issueTwoFactorChallenge } from '../lib/two-factor';

const AUTH_RATE_LIMIT = { rateLimit: { max: 20, timeWindow: '1 minute' } } as const;

function defaultCategoriesData(userId: string) {
  return DEFAULT_CATEGORIES.map((category, index) => ({
    userId,
    name: category.name,
    type: category.type,
    bucket: category.bucket,
    icon: category.icon,
    isSystem: true,
    sortOrder: index,
  }));
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function googleDisplayName(profile: GoogleProfile): string {
  const fromGoogle = profile.name?.replace(/\s+/g, ' ').trim();
  if (fromGoogle && fromGoogle.length >= 2) return fromGoogle.slice(0, 80);
  const localPart =
    profile.email
      .split('@')[0]
      ?.replace(/[._-]+/g, ' ')
      .trim() ?? '';
  if (localPart.length >= 2) return localPart.slice(0, 80);
  return 'Usuario de Google';
}

function redirectWithAuthError(reply: FastifyReply, origin: string, code: string): FastifyReply {
  return reply.redirect(`${normalizeOrigin(origin)}/login?authError=${encodeURIComponent(code)}`);
}

function withQuery(url: string, key: string, value: string): string {
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

function redirectWithReauthError(
  reply: FastifyReply,
  origin: string,
  returnTo: string,
  code: string,
): FastifyReply {
  const target = `${normalizeOrigin(origin)}${sanitizeReturnTo(returnTo)}`;
  return reply.redirect(withQuery(target, 'reauthError', code));
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const { prisma, config } = app;

  // POST /api/v1/auth/register
  app.post('/auth/register', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const input = parseWith(registerSchema, request.body);
    const email = input.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw conflict('Ya existe una cuenta con ese correo', 'EMAIL_TAKEN');

    const passwordHash = await hashPassword(input.password);

    let user: {
      id: string;
      name: string;
      email: string;
      createdAt: Date;
      passwordHash: string | null;
      googleId: string | null;
    };
    try {
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { name: input.name, email, passwordHash },
          select: {
            id: true,
            name: true,
            email: true,
            createdAt: true,
            passwordHash: true,
            googleId: true,
          },
        });
        await tx.profile.create({ data: { userId: created.id } });
        await tx.category.createMany({ data: defaultCategoriesData(created.id) });
        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw conflict('Ya existe una cuenta con ese correo', 'EMAIL_TAKEN');
      }
      throw error;
    }

    const session = await createSession(prisma, user.id, request.headers['user-agent'], config);
    setSessionCookie(reply, config, session.token);

    const profile = await prisma.profile.findUniqueOrThrow({ where: { userId: user.id } });
    const body: SessionResponse = { user: toUserDTO(user), profile: toProfileDTO(profile) };
    return reply.status(201).send(body);
  });

  // POST /api/v1/auth/login
  app.post('/auth/login', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const input = parseWith(loginSchema, request.body);
    const email = input.email.toLowerCase();

    const user = await prisma.user.findUnique({ where: { email } });
    // Verificamos siempre contra un hash (real o de relleno) para no filtrar por tiempo
    // si el correo existe o no.
    const storedHash = user?.passwordHash ?? (await getDummyHash());
    const valid = await verifyPassword(storedHash, input.password);
    if (!user || !valid) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Correo o contraseña incorrectos');
    }

    // Con 2FA activo no se emite sesión todavía: se abre un desafío de 5 minutos.
    if (user.twoFactorEnabledAt) {
      const challenge = await issueTwoFactorChallenge(prisma, reply, config, user.id);
      request.log.info(
        {
          audit: '2fa.challenge_issued',
          userId: user.id,
          flow: 'password',
          challengeId: challenge.id,
        },
        '2fa.challenge_issued',
      );
      const body: TwoFactorRequiredResponse = {
        twoFactorRequired: true,
        challengeTtlSeconds: TWO_FACTOR_CHALLENGE_TTL_SECONDS,
      };
      return reply.send(body);
    }

    // Rotación de sesión: cualquier sesión previa de esta cookie se revoca.
    const previousToken = request.cookies[config.cookieName];
    if (previousToken) {
      await prisma.session.deleteMany({ where: { tokenHash: hashToken(previousToken) } });
    }

    const session = await createSession(prisma, user.id, request.headers['user-agent'], config);
    setSessionCookie(reply, config, session.token);

    return reply.send(await buildSessionResponse(prisma, user.id));
  });

  // GET /api/v1/auth/providers — qué métodos de acceso están configurados.
  app.get('/auth/providers', async (request, reply) => {
    const origin = resolveWebOrigin(request, config);
    const settings = getGoogleSettings(config, origin);
    const body: AuthProvidersResponse = {
      google: Boolean(settings && isGoogleRedirectUriSupported(settings.redirectUri)),
    };
    return reply.send(body);
  });

  // GET /api/v1/auth/google — inicia OAuth 2.0 Authorization Code + PKCE con Google.
  app.get('/auth/google', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const origin = resolveWebOrigin(request, config);
    const query = request.query as { returnTo?: unknown; mode?: unknown } | undefined;
    const reauth = query?.mode === 'reauth';
    const returnTo = sanitizeReturnTo(query?.returnTo);

    if (reauth) {
      if (!request.auth) {
        return reply.redirect(`${normalizeOrigin(origin)}/login`);
      }
      if (!request.auth.user.googleId) {
        return redirectWithReauthError(reply, origin, returnTo, 'google_not_linked');
      }
    }

    const settings = getGoogleSettings(config, origin);
    if (!settings || !isGoogleRedirectUriSupported(settings.redirectUri)) {
      if (reauth) {
        return redirectWithReauthError(reply, origin, returnTo, 'google_unavailable');
      }
      return redirectWithAuthError(reply, origin, 'google_unavailable');
    }

    const { state, codeVerifier, codeChallenge } = createGoogleAuthRequest();
    setGoogleStateCookie(
      reply,
      config,
      encodeGoogleState({
        state,
        codeVerifier,
        origin,
        returnTo,
        ...(reauth && request.auth
          ? {
              mode: 'reauth' as const,
              reauthSessionId: request.auth.sessionId,
              reauthUserId: request.auth.user.id,
            }
          : { mode: 'login' as const }),
      }),
    );
    return reply.redirect(buildGoogleAuthUrl(settings, state, codeChallenge));
  });

  // GET /api/v1/auth/google/callback — Google vuelve aquí con ?code y ?state.
  app.get('/auth/google/callback', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const query = request.query as { code?: unknown; state?: unknown; error?: unknown };
    const saved = decodeGoogleState(request.cookies[GOOGLE_STATE_COOKIE_NAME]);
    clearGoogleStateCookie(reply, config);

    const allowed = new Set(config.allowedOrigins.map(normalizeOrigin));
    const origin =
      saved && allowed.has(normalizeOrigin(saved.origin))
        ? normalizeOrigin(saved.origin)
        : resolveWebOrigin(request, config);

    if (typeof query.error === 'string') {
      const code = query.error === 'access_denied' ? 'google_cancelled' : 'google_failed';
      return redirectWithAuthError(reply, origin, code);
    }

    const receivedState = typeof query.state === 'string' ? query.state : '';
    if (!saved || !receivedState || !statesMatch(saved.state, receivedState)) {
      return redirectWithAuthError(reply, origin, 'google_state');
    }
    if (typeof query.code !== 'string' || query.code.length === 0) {
      return redirectWithAuthError(reply, origin, 'google_failed');
    }

    const settings = getGoogleSettings(config, origin);
    if (!settings || !isGoogleRedirectUriSupported(settings.redirectUri)) {
      return redirectWithAuthError(reply, origin, 'google_unavailable');
    }

    let googleProfile: GoogleProfile;
    try {
      const accessToken = await exchangeGoogleCode(settings, query.code, saved.codeVerifier);
      googleProfile = await fetchGoogleProfile(accessToken);
    } catch (error) {
      request.log.error({ err: error }, 'Falló el canje de código con Google');
      return redirectWithAuthError(reply, origin, 'google_failed');
    }

    if (!googleProfile.emailVerified) {
      return redirectWithAuthError(reply, origin, 'google_email_unverified');
    }

    // Re-autenticación con Google para acciones sensibles (2FA, etc.).
    if (saved.mode === 'reauth') {
      const auth = request.auth;
      if (
        !auth ||
        auth.sessionId !== saved.reauthSessionId ||
        auth.user.id !== saved.reauthUserId
      ) {
        return redirectWithReauthError(reply, origin, saved.returnTo, 'reauth_session');
      }
      if (
        !auth.user.googleId ||
        auth.user.googleId !== googleProfile.googleId ||
        auth.user.email !== googleProfile.email
      ) {
        return redirectWithReauthError(reply, origin, saved.returnTo, 'google_mismatch');
      }
      try {
        await prisma.session.update({
          where: { id: auth.sessionId },
          data: { reauthenticatedAt: new Date() },
        });
      } catch (error) {
        request.log.error({ err: error }, 'No se pudo marcar la re-autenticación de la sesión');
        return redirectWithReauthError(reply, origin, saved.returnTo, 'reauth_session');
      }
      request.log.info(
        { audit: 'auth.reauthenticated_google', userId: auth.user.id },
        'auth.reauthenticated_google',
      );
      const target = `${origin}${sanitizeReturnTo(saved.returnTo)}`;
      return reply.redirect(withQuery(target, 'reauth', '1'));
    }

    let user: {
      id: string;
      name: string;
      email: string;
      createdAt: Date;
      passwordHash: string | null;
      googleId: string | null;
      twoFactorEnabledAt: Date | null;
    };
    try {
      user = await prisma.$transaction(async (tx) => {
        const byGoogle = await tx.user.findUnique({ where: { googleId: googleProfile.googleId } });
        if (byGoogle) return byGoogle;

        const byEmail = await tx.user.findUnique({ where: { email: googleProfile.email } });
        if (byEmail) {
          if (byEmail.googleId && byEmail.googleId !== googleProfile.googleId) {
            throw new AppError(
              409,
              'GOOGLE_ACCOUNT_CONFLICT',
              'Ese correo ya está vinculado a otra cuenta de Google',
            );
          }
          if (byEmail.googleId) return byEmail;
          return tx.user.update({
            where: { id: byEmail.id },
            data: { googleId: googleProfile.googleId },
          });
        }

        const created = await tx.user.create({
          data: {
            name: googleDisplayName(googleProfile),
            email: googleProfile.email,
            googleId: googleProfile.googleId,
            passwordHash: null,
          },
        });
        await tx.profile.create({ data: { userId: created.id } });
        await tx.category.createMany({ data: defaultCategoriesData(created.id) });
        return created;
      });
    } catch (error) {
      if (error instanceof AppError && error.code === 'GOOGLE_ACCOUNT_CONFLICT') {
        return redirectWithAuthError(reply, origin, 'google_conflict');
      }
      request.log.error({ err: error }, 'No se pudo crear o vincular la cuenta de Google');
      return redirectWithAuthError(reply, origin, 'google_failed');
    }

    // Si la cuenta tiene 2FA, el callback redirige al login para pedir el código
    // sin emitir una sesión todavía; el returnTo queda guardado en el desafío.
    if (user.twoFactorEnabledAt) {
      const challenge = await issueTwoFactorChallenge(
        prisma,
        reply,
        config,
        user.id,
        saved.returnTo,
      );
      request.log.info(
        {
          audit: '2fa.challenge_issued',
          userId: user.id,
          flow: 'google',
          challengeId: challenge.id,
        },
        '2fa.challenge_issued',
      );
      return reply.redirect(`${origin}/login?twoFactor=1`);
    }

    // Rotación de sesión: revoke any previous session tied to this browser cookie.
    const previousToken = request.cookies[config.cookieName];
    if (previousToken) {
      await prisma.session.deleteMany({ where: { tokenHash: hashToken(previousToken) } });
    }

    const session = await createSession(prisma, user.id, request.headers['user-agent'], config);
    setSessionCookie(reply, config, session.token);
    return reply.redirect(`${origin}${sanitizeReturnTo(saved.returnTo)}`);
  });

  // POST /api/v1/auth/logout
  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies[config.cookieName];
    if (token) {
      await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    }
    const challengeToken = request.cookies[TWO_FACTOR_COOKIE_NAME];
    if (challengeToken) {
      await prisma.twoFactorChallenge.deleteMany({
        where: { tokenHash: hashToken(challengeToken) },
      });
    }
    clearSessionCookie(reply, config);
    clearTwoFactorChallengeCookie(reply, config);
    return reply.status(204).send();
  });

  // GET /api/v1/auth/me
  app.get('/auth/me', { preHandler: app.requireAuth }, async (request, reply) => {
    const auth = request.auth!;
    if (auth.profile) {
      const body: SessionResponse = {
        user: toUserDTO(auth.user),
        profile: toProfileDTO(auth.profile),
      };
      return reply.send(body);
    }
    return reply.send(await buildSessionResponse(prisma, auth.user.id));
  });

  // POST /api/v1/auth/change-password
  app.post(
    '/auth/change-password',
    { preHandler: app.requireAuth, config: AUTH_RATE_LIMIT },
    async (request, reply) => {
      const auth = request.auth!;
      const input = parseWith(changePasswordSchema, request.body);

      const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
      if (!user.passwordHash) {
        throw new AppError(
          400,
          'PASSWORD_NOT_SET',
          'Tu cuenta entra con Google y no tiene contraseña local.',
        );
      }
      const valid = await verifyPassword(user.passwordHash, input.currentPassword);
      if (!valid) {
        throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'La contraseña actual no es correcta');
      }
      if (input.currentPassword === input.newPassword) {
        throw new AppError(
          400,
          'SAME_PASSWORD',
          'La nueva contraseña debe ser diferente a la actual',
        );
      }

      const passwordHash = await hashPassword(input.newPassword);
      await prisma.$transaction([
        prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
        // Revocar todas las sesiones (incluida la actual) y emitir una nueva.
        prisma.session.deleteMany({ where: { userId: user.id } }),
      ]);

      const session = await createSession(prisma, user.id, request.headers['user-agent'], config);
      setSessionCookie(reply, config, session.token);
      return reply.send(await buildSessionResponse(prisma, user.id));
    },
  );
}
