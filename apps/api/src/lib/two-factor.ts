import type { FastifyReply } from 'fastify';
import { TWO_FACTOR_COOKIE_NAME, type AppConfig } from '../env';
import type { Db } from '../prisma';
import { generateSessionToken, hashToken } from './auth';
import { sanitizeReturnTo } from './google';
import {
  REAUTH_WINDOW_MS,
  TWO_FACTOR_CHALLENGE_COOKIE_PATH,
  TWO_FACTOR_CHALLENGE_TTL_SECONDS,
  TWO_FACTOR_MAX_ATTEMPTS,
} from './totp';

function challengeCookieOptions(config: AppConfig) {
  return {
    path: TWO_FACTOR_CHALLENGE_COOKIE_PATH,
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.cookieSecure,
  };
}

export function setTwoFactorChallengeCookie(
  reply: FastifyReply,
  config: AppConfig,
  token: string,
): void {
  reply.setCookie(TWO_FACTOR_COOKIE_NAME, token, {
    ...challengeCookieOptions(config),
    maxAge: TWO_FACTOR_CHALLENGE_TTL_SECONDS,
  });
}

export function clearTwoFactorChallengeCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(TWO_FACTOR_COOKIE_NAME, challengeCookieOptions(config));
}

export interface IssuedTwoFactorChallenge {
  id: string;
  expiresAt: Date;
}

/**
 * Crea un desafío de dos pasos (5 minutos, cookie httpOnly) sin emitir sesión.
 * Limpia desafíos vencidos de forma oportunista.
 */
export async function issueTwoFactorChallenge(
  db: Db,
  reply: FastifyReply,
  config: AppConfig,
  userId: string,
  returnTo?: string | null,
): Promise<IssuedTwoFactorChallenge> {
  const token = generateSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TWO_FACTOR_CHALLENGE_TTL_SECONDS * 1000);
  const [, challenge] = await db.$transaction([
    db.twoFactorChallenge.deleteMany({ where: { expiresAt: { lt: now } } }),
    db.twoFactorChallenge.create({
      data: {
        tokenHash: hashToken(token),
        userId,
        expiresAt,
        maxAttempts: TWO_FACTOR_MAX_ATTEMPTS,
        returnTo: returnTo === undefined || returnTo === null ? null : sanitizeReturnTo(returnTo),
      },
      select: { id: true, expiresAt: true },
    }),
  ]);
  setTwoFactorChallengeCookie(reply, config, token);
  return challenge;
}

export function isReauthFresh(reauthenticatedAt: Date | null, now = Date.now()): boolean {
  return reauthenticatedAt !== null && now - reauthenticatedAt.getTime() <= REAUTH_WINDOW_MS;
}
