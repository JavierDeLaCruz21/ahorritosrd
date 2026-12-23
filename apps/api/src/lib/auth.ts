import { createHash, randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { FastifyReply } from 'fastify';
import type { AppConfig } from '../env';
import type { Db } from '../prisma';

// Parámetros OWASP recomendados para Argon2id: 19 MiB, 2 iteraciones, 1 hilo.
// (Son exactamente los valores por defecto de @node-rs/argon2, que usa Argon2id.)
const ARGON2_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | null = null;

/**
 * Hash de relleno para igualar el costo de verificación cuando el correo no existe
 * (evita filtrar qué cuentas están registradas por tiempo de respuesta).
 */
export function getDummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword('ahorritosrd-dummy-password-for-timing');
  return dummyHashPromise;
}

/** Token opaco de sesión (256 bits). Solo viaja en la cookie; en la base se guarda su hash. */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface CreatedSession {
  id: string;
  token: string;
  expiresAt: Date;
}

export async function createSession(
  db: Pick<Db, 'session'>,
  userId: string,
  userAgent: string | undefined,
  config: AppConfig,
): Promise<CreatedSession> {
  const token = generateSessionToken();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionTtlMs);
  const session = await db.session.create({
    data: {
      tokenHash: hashToken(token),
      userId,
      expiresAt,
      lastUsedAt: now,
      userAgent: userAgent ? userAgent.slice(0, 255) : null,
    },
    select: { id: true },
  });
  return { id: session.id, token, expiresAt };
}

export function sessionCookieOptions(config: AppConfig) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: config.cookieSecure,
    ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
    maxAge: Math.floor(config.sessionTtlMs / 1000),
  };
}

export function setSessionCookie(reply: FastifyReply, config: AppConfig, token: string): void {
  reply.setCookie(config.cookieName, token, sessionCookieOptions(config));
}

export function clearSessionCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(config.cookieName, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    ...(config.cookieDomain ? { domain: config.cookieDomain } : {}),
  });
}
