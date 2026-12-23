import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../env';
import { GOOGLE_STATE_COOKIE_NAME } from '../env';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';
const GOOGLE_STATE_TTL_SECONDS = 10 * 60;
const GOOGLE_STATE_PATH = '/api/v1/auth/google';

export interface GoogleSettings {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleAuthRequest {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
}

export interface GoogleStatePayload {
  state: string;
  codeVerifier: string;
  origin: string;
  returnTo: string;
  /** `reauth` vincula el flujo a una sesión ya autenticada (re-autenticación sensible). */
  mode?: 'login' | 'reauth';
  reauthSessionId?: string;
  reauthUserId?: string;
}

export interface GoogleProfile {
  googleId: string;
  email: string;
  emailVerified: boolean;
  name: string | undefined;
}

export class GoogleOAuthError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'GoogleOAuthError';
    this.code = code;
  }
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

function originOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}

/**
 * Elige el origen web desde el que se inició el flujo (para volver ahí y construir
 * el redirect_uri). Solo acepta orígenes de la allowlist `APP_ORIGIN`.
 */
export function resolveWebOrigin(request: FastifyRequest, config: AppConfig): string {
  const allowed = config.allowedOrigins.map(normalizeOrigin).filter(Boolean);
  const pickAllowed = (value: string | undefined): string | undefined => {
    const origin = originOf(value);
    return origin && allowed.includes(origin) ? origin : undefined;
  };

  const fromReferer = pickAllowed(request.headers.referer);
  if (fromReferer) return fromReferer;

  const host = request.headers.host;
  if (host) {
    const forwardedProto = request.headers['x-forwarded-proto'];
    const proto =
      (Array.isArray(forwardedProto) ? forwardedProto[0] : forwardedProto)?.split(',')[0]?.trim() ||
      (config.cookieSecure ? 'https' : 'http');
    const fromHost = pickAllowed(`${proto}://${host}`);
    if (fromHost) return fromHost;
  }

  return allowed[0] ?? 'http://localhost:5173';
}

export function getGoogleSettings(config: AppConfig, origin: string): GoogleSettings | null {
  const clientId = config.googleClientId?.trim();
  const clientSecret = config.googleClientSecret?.trim();
  if (!clientId || !clientSecret) return null;
  const redirectUri =
    config.googleRedirectUri?.trim() || `${normalizeOrigin(origin)}/api/v1/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function isGoogleRedirectUriSupported(redirectUri: string): boolean {
  try {
    const url = new URL(redirectUri);
    if (url.protocol === 'https:') return true;
    if (url.protocol !== 'http:') return false;
    return (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '::1' ||
      url.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export function createGoogleAuthRequest(): GoogleAuthRequest {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(48).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');
  return { state, codeVerifier, codeChallenge };
}

export function buildGoogleAuthUrl(
  settings: GoogleSettings,
  state: string,
  codeChallenge: string,
): string {
  const params = new URLSearchParams({
    client_id: settings.clientId,
    redirect_uri: settings.redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

/** Sanitiza la ruta relativa a la que volver tras el login (evita open redirects). */
export function sanitizeReturnTo(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const value = raw.trim();
  if (
    value.length === 0 ||
    value.length > 500 ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    value.startsWith('/api') ||
    value.startsWith('/login')
  ) {
    return '/';
  }
  return value;
}

export function encodeGoogleState(payload: GoogleStatePayload): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeGoogleState(raw: string | undefined): GoogleStatePayload | null {
  if (!raw) return null;
  try {
    const data = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<
      Record<keyof GoogleStatePayload, unknown>
    >;
    if (
      typeof data.state !== 'string' ||
      typeof data.codeVerifier !== 'string' ||
      typeof data.origin !== 'string' ||
      typeof data.returnTo !== 'string' ||
      data.state.length === 0 ||
      data.codeVerifier.length === 0
    ) {
      return null;
    }
    const base: GoogleStatePayload = {
      state: data.state,
      codeVerifier: data.codeVerifier,
      origin: data.origin,
      returnTo: sanitizeReturnTo(data.returnTo),
    };
    if (data.mode === 'reauth') {
      if (typeof data.reauthSessionId !== 'string' || typeof data.reauthUserId !== 'string') {
        return null;
      }
      return {
        ...base,
        mode: 'reauth',
        reauthSessionId: data.reauthSessionId,
        reauthUserId: data.reauthUserId,
      };
    }
    return { ...base, mode: 'login' };
  } catch {
    return null;
  }
}

export function statesMatch(expected: string, received: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function setGoogleStateCookie(reply: FastifyReply, config: AppConfig, value: string): void {
  reply.setCookie(GOOGLE_STATE_COOKIE_NAME, value, {
    path: GOOGLE_STATE_PATH,
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
    maxAge: GOOGLE_STATE_TTL_SECONDS,
  });
}

export function clearGoogleStateCookie(reply: FastifyReply, config: AppConfig): void {
  reply.clearCookie(GOOGLE_STATE_COOKIE_NAME, {
    path: GOOGLE_STATE_PATH,
    httpOnly: true,
    sameSite: 'lax',
    secure: config.cookieSecure,
  });
}

export async function exchangeGoogleCode(
  settings: GoogleSettings,
  code: string,
  codeVerifier: string,
): Promise<string> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: settings.clientId,
      client_secret: settings.clientSecret,
      redirect_uri: settings.redirectUri,
      code_verifier: codeVerifier,
    }).toString(),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new GoogleOAuthError(
      'GOOGLE_TOKEN_EXCHANGE_FAILED',
      `Google respondió ${response.status} al canjear el código`,
    );
  }

  const data = (await response.json()) as { access_token?: unknown };
  if (typeof data.access_token !== 'string' || data.access_token.length === 0) {
    throw new GoogleOAuthError('GOOGLE_TOKEN_MISSING', 'Google no devolvió un access token');
  }
  return data.access_token;
}

export async function fetchGoogleProfile(accessToken: string): Promise<GoogleProfile> {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new GoogleOAuthError(
      'GOOGLE_USERINFO_FAILED',
      `Google respondió ${response.status} al pedir el perfil`,
    );
  }

  const data = (await response.json()) as {
    sub?: unknown;
    email?: unknown;
    email_verified?: unknown;
    name?: unknown;
  };
  if (typeof data.sub !== 'string' || data.sub.length === 0) {
    throw new GoogleOAuthError(
      'GOOGLE_SUB_MISSING',
      'Google no devolvió el identificador de cuenta',
    );
  }
  if (typeof data.email !== 'string' || data.email.trim().length === 0) {
    throw new GoogleOAuthError('GOOGLE_EMAIL_MISSING', 'Google no devolvió un correo');
  }

  return {
    googleId: data.sub,
    email: data.email.trim().toLowerCase(),
    emailVerified: data.email_verified === true || data.email_verified === 'true',
    name: typeof data.name === 'string' ? data.name.trim() : undefined,
  };
}
