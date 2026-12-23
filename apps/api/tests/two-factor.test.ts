import { randomBytes } from 'node:crypto';
import {
  type ApiErrorBody,
  type LoginResponse,
  type SessionResponse,
  type TwoFactorRecoveryCodesResponse,
  type TwoFactorRequiredResponse,
  type TwoFactorSetupResponse,
  type TwoFactorStatusResponse,
  type TwoFactorVerifyResponse,
} from '@ahorritosrd/shared';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_STATE_COOKIE_NAME, TWO_FACTOR_COOKIE_NAME } from '../src/env';
import {
  base32Decode,
  base32Encode,
  buildOtpauthUri,
  decryptTotpSecret,
  encryptTotpSecret,
  generateHotp,
  generateRecoveryCodes,
  generateTotp,
  generateTotpAtStep,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  parseTotpEncryptionKey,
  totpStepAt,
  verifyRecoveryCode,
  verifyTotpCode,
} from '../src/lib/totp';
import {
  SESSION_COOKIE,
  auth,
  closeTestApp,
  createTestApp,
  readCookie,
  registerUser,
  resetDatabase,
  type TestContext,
  type TestUser,
} from './helpers';

const WEB_ORIGIN = 'http://localhost:5173';
const GOOGLE_REDIRECT_URI = `${WEB_ORIGIN}/api/v1/auth/google/callback`;
const TEST_KEY_BASE64 = Buffer.alloc(32, 7).toString('base64');
const BASE_TIME = new Date('2026-12-23T12:00:00.000Z');
const PASSWORD = 'secreto123';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp({
    allowedOrigins: [WEB_ORIGIN],
    googleClientId: 'test-client-id',
    googleClientSecret: 'test-client-secret',
    googleRedirectUri: GOOGLE_REDIRECT_URI,
  });
});

afterAll(async () => {
  await closeTestApp(ctx);
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(BASE_TIME);
  await resetDatabase(ctx.prisma);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setCookies(res: LightMyRequestResponse): string[] {
  const header = res.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function rawCookie(res: LightMyRequestResponse, name: string): string | undefined {
  return setCookies(res).find((raw) => raw.startsWith(`${name}=`));
}

function mustCookie(res: LightMyRequestResponse, name: string): string {
  const value = readCookie(res, name);
  if (!value) throw new Error(`No se encontrÃ³ la cookie ${name}: ${res.body}`);
  return value;
}

function errorCode(res: LightMyRequestResponse): string {
  return (res.json() as ApiErrorBody).error.code;
}

function wrongSixDigitCode(secret: string, step: number): string {
  const valid = new Set([-1, 0, 1].map((delta) => generateTotpAtStep(secret, step + delta)));
  for (let value = 0; value < 1_000_000; value += 1) {
    const candidate = value.toString().padStart(6, '0');
    if (!valid.has(candidate)) return candidate;
  }
  throw new Error('No se encontrÃ³ un cÃ³digo invÃ¡lido');
}

async function setupTwoFactor(
  user: TestUser,
  currentPassword: string | null = PASSWORD,
): Promise<TwoFactorSetupResponse> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/2fa/setup',
    ...auth(user.cookie),
    payload: currentPassword === null ? {} : { currentPassword },
  });
  if (res.statusCode !== 200) throw new Error(`setup 2FA fallÃ³: ${res.statusCode} ${res.body}`);
  return res.json() as TwoFactorSetupResponse;
}

async function enableTwoFactor(
  user: TestUser,
  secret: string,
  step = totpStepAt(Date.now()),
): Promise<TwoFactorRecoveryCodesResponse> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/2fa/enable',
    ...auth(user.cookie),
    payload: { code: generateTotpAtStep(secret, step) },
  });
  if (res.statusCode !== 200) throw new Error(`enable 2FA fallÃ³: ${res.statusCode} ${res.body}`);
  return res.json() as TwoFactorRecoveryCodesResponse;
}

async function setupEnabledUser(
  overrides: Partial<{ name: string; email: string; password: string }> = {},
): Promise<{
  user: TestUser;
  setup: TwoFactorSetupResponse;
  recoveryCodes: string[];
  step: number;
}> {
  const user = await registerUser(ctx.app, overrides);
  const setup = await setupTwoFactor(user, overrides.password ?? PASSWORD);
  const step = totpStepAt(Date.now());
  const { recoveryCodes } = await enableTwoFactor(user, setup.secret, step);
  return { user, setup, recoveryCodes, step };
}

async function passwordLogin(email: string, password = PASSWORD, cookie?: string) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password },
    ...(cookie ? auth(cookie) : {}),
  });
}

async function loginChallenge(
  email: string,
  password = PASSWORD,
): Promise<{ challengeCookie: string; raw: string | undefined; res: LightMyRequestResponse }> {
  const res = await passwordLogin(email, password);
  if (res.statusCode !== 200) throw new Error(`login fallÃ³: ${res.statusCode} ${res.body}`);
  const challengeCookie = mustCookie(res, TWO_FACTOR_COOKIE_NAME);
  return {
    challengeCookie,
    raw: rawCookie(res, TWO_FACTOR_COOKIE_NAME),
    res,
  };
}

async function verifyTotp(challengeCookie: string, code: string) {
  return ctx.app.inject({
    method: 'POST',
    url: '/api/v1/auth/2fa/verify',
    cookies: { [TWO_FACTOR_COOKIE_NAME]: challengeCookie },
    payload: { code },
  });
}

interface GoogleMockOptions {
  profile?: {
    sub: string;
    email: string;
    email_verified: boolean;
    name?: string;
  };
}

function mockGoogleFetch(options: GoogleMockOptions = {}) {
  const profile = options.profile ?? {
    sub: 'google-sub-1',
    email: 'google@example.com',
    email_verified: true,
    name: 'Usuario Google',
  };
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(
        JSON.stringify({ access_token: 'google-access-token', token_type: 'Bearer' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
      return new Response(JSON.stringify(profile), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Fetch inesperado a ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock };
}

async function startGoogleFlow(
  options: {
    returnTo?: string;
    mode?: 'reauth';
    sessionCookie?: string;
  } = {},
) {
  const query = new URLSearchParams();
  if (options.returnTo && options.returnTo !== '/') query.set('returnTo', options.returnTo);
  if (options.mode === 'reauth') query.set('mode', 'reauth');
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/auth/google${suffix}`,
    headers: { referer: `${WEB_ORIGIN}/login` },
    ...(options.sessionCookie ? auth(options.sessionCookie) : {}),
  });
  const location = String(response.headers.location ?? '');
  const state = location.startsWith('https://accounts.google.com/')
    ? (new URL(location).searchParams.get('state') ?? '')
    : '';
  return {
    response,
    location,
    state,
    stateCookie: readCookie(response, GOOGLE_STATE_COOKIE_NAME) ?? '',
  };
}

async function googleCallback(query: Record<string, string>, cookies: Record<string, string>) {
  const params = new URLSearchParams(query);
  return ctx.app.inject({
    method: 'GET',
    url: `/api/v1/auth/google/callback?${params.toString()}`,
    cookies,
  });
}

describe('TOTP, cifrado y cÃ³digos de recuperaciÃ³n (unidad)', () => {
  it('codifica y decodifica Base32 (RFC 4648) y el secreto tiene 160 bits', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString('utf8')).toBe('foobar');
    expect(base32Decode('mzxw 6ytb oi====').toString('utf8')).toBe('foobar');
    expect(() => base32Decode('NO-VALIDO!')).toThrow();

    const secret = generateTotpSecret();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(base32Decode(secret)).toHaveLength(20);
  });

  it('cumple los vectores de prueba RFC 6238 (HMAC-SHA1, 8 dÃ­gitos)', () => {
    // 12345678901234567890 en ASCII, codificado en Base32.
    const rfcSecret = base32Encode(Buffer.from('12345678901234567890'));
    const vectors: [number, string][] = [
      [59_000, '94287082'],
      [1_111_111_109_000, '07081804'],
      [1_111_111_111_000, '14050471'],
      [1_234_567_890_000, '89005924'],
      [2_000_000_000_000, '69279037'],
      [20_000_000_000_000, '65353130'],
    ];
    for (const [timeMs, expected] of vectors) {
      expect(generateTotp(rfcSecret, timeMs, 8)).toBe(expected);
    }
    // Con 6 dÃ­gitos se conservan los Ãºltimos 6 del vector de 8.
    expect(generateTotp(rfcSecret, 59_000)).toBe('287082');
    expect(generateHotp(rfcSecret, 1)).toBe('287082');
  });

  it('acepta Â±30 s y rechaza cÃ³digos fuera de ventana o mal formados', () => {
    const secret = generateTotpSecret();
    const step = 100_000;
    const now = step * 30_000;
    const previous = generateTotpAtStep(secret, step - 1);
    const current = generateTotpAtStep(secret, step);
    const next = generateTotpAtStep(secret, step + 1);
    const farPrevious = generateTotpAtStep(secret, step - 2);
    const farNext = generateTotpAtStep(secret, step + 2);

    expect(verifyTotpCode(secret, previous, now)).toBe(step - 1);
    expect(verifyTotpCode(secret, current, now)).toBe(step);
    expect(verifyTotpCode(secret, next, now)).toBe(step + 1);
    expect(verifyTotpCode(secret, farPrevious, now)).toBeNull();
    expect(verifyTotpCode(secret, farNext, now)).toBeNull();
    expect(verifyTotpCode(secret, 'abcdef', now)).toBeNull();
    expect(verifyTotpCode(secret, '12345', now)).toBeNull();
    expect(verifyTotpCode(secret, `${current}0`, now)).toBeNull();
    const tampered = `${current.slice(0, 5)}${current.endsWith('0') ? '1' : '0'}`;
    if (tampered !== current) expect(verifyTotpCode(secret, tampered, now)).not.toBe(step);
  });

  it('cifra el secreto con AES-256-GCM y detecta manipulaciÃ³n o clave incorrecta', () => {
    const key = parseTotpEncryptionKey(TEST_KEY_BASE64);
    const hexKey = parseTotpEncryptionKey(Buffer.alloc(32, 9).toString('hex'));
    expect(key).toHaveLength(32);
    expect(hexKey).toHaveLength(32);
    expect(() => parseTotpEncryptionKey(undefined)).toThrow();
    expect(() => parseTotpEncryptionKey('corta')).toThrow();
    expect(() => parseTotpEncryptionKey(randomBytes(31).toString('base64'))).toThrow();

    const secret = generateTotpSecret();
    const first = encryptTotpSecret(secret, key);
    const second = encryptTotpSecret(secret, key);
    expect(first).not.toBe(second);
    expect(first).not.toContain(secret);
    expect(first.startsWith('v1.')).toBe(true);
    expect(decryptTotpSecret(first, key)).toBe(secret);

    const parts = first.split('.');
    const tamperedTag = [...parts];
    tamperedTag[2] = Buffer.from(
      Buffer.from(parts[2] ?? '', 'base64url').map((byte) => byte ^ 0xff),
    ).toString('base64url');
    expect(() => decryptTotpSecret(tamperedTag.join('.'), key)).toThrow();

    const tamperedCipher = [...parts];
    tamperedCipher[3] = Buffer.from(
      Buffer.from(parts[3] ?? '', 'base64url').map((byte) => byte ^ 0x01),
    ).toString('base64url');
    expect(() => decryptTotpSecret(tamperedCipher.join('.'), key)).toThrow();

    expect(() => decryptTotpSecret(first, hexKey)).toThrow();
    expect(() => decryptTotpSecret('v2.a.b.c', key)).toThrow();
  });

  it('genera cÃ³digos de recuperaciÃ³n de un solo uso con hash Argon2id', async () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      expect(normalizeRecoveryCode(code)).toHaveLength(12);
    }

    const code = codes[0]!;
    const hash = await hashRecoveryCode(code);
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain(normalizeRecoveryCode(code));
    expect(await verifyRecoveryCode(hash, code)).toBe(true);
    expect(await verifyRecoveryCode(hash, code.toLowerCase().replace(/-/g, ' '))).toBe(true);
    expect(await verifyRecoveryCode(hash, 'AAAA-BBBB-CCCC')).toBe(false);
    expect(await verifyRecoveryCode(hash, 'corta')).toBe(false);
  });

  it('construye una URI otpauth estÃ¡ndar', () => {
    const secret = 'JBSWY3DPEHPK3PXP';
    const uri = buildOtpauthUri('ana@example.com', secret);
    expect(uri.startsWith('otpauth://totp/AhorritosRD%3Aana%40example.com?')).toBe(true);
    const url = new URL(uri);
    expect(url.protocol).toBe('otpauth:');
    expect(url.searchParams.get('secret')).toBe(secret);
    expect(url.searchParams.get('issuer')).toBe('AhorritosRD');
    expect(url.searchParams.get('algorithm')).toBe('SHA1');
    expect(url.searchParams.get('digits')).toBe('6');
    expect(url.searchParams.get('period')).toBe('30');
  });
});

describe('2FA con contraseÃ±a', () => {
  it('exige re-autenticaciÃ³n y guarda el secreto cifrado hasta confirmar el cÃ³digo', async () => {
    const user = await registerUser(ctx.app, { password: PASSWORD });

    const anonymous = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/2fa/status',
    });
    expect(anonymous.statusCode).toBe(401);

    const initial = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/2fa/status',
      ...auth(user.cookie),
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toEqual({
      enabled: false,
      enabledAt: null,
      recoveryCodesRemaining: 0,
    } satisfies TwoFactorStatusResponse);

    const withoutReauth = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/setup',
      ...auth(user.cookie),
      payload: {},
    });
    expect(withoutReauth.statusCode).toBe(403);
    expect(errorCode(withoutReauth)).toBe('REAUTH_REQUIRED');

    const wrongPassword = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/setup',
      ...auth(user.cookie),
      payload: { currentPassword: 'incorrecta' },
    });
    expect(wrongPassword.statusCode).toBe(400);
    expect(errorCode(wrongPassword)).toBe('INVALID_CURRENT_PASSWORD');

    const setup = await setupTwoFactor(user);
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(setup.accountName).toBe(user.email);
    expect(setup.issuer).toBe('AhorritosRD');
    expect(setup.algorithm).toBe('SHA1');
    expect(setup.digits).toBe(6);
    expect(setup.period).toBe(30);
    expect(setup.otpauthUri).toBe(buildOtpauthUri(user.email, setup.secret));

    const stored = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    expect(stored.twoFactorEnabledAt).toBeNull();
    expect(stored.twoFactorSecretCiphertext).toBeTruthy();
    expect(stored.twoFactorSecretCiphertext).not.toContain(setup.secret);
    expect(
      decryptTotpSecret(stored.twoFactorSecretCiphertext!, parseTotpEncryptionKey(TEST_KEY_BASE64)),
    ).toBe(setup.secret);

    const stillDisabled = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/2fa/status',
      ...auth(user.cookie),
    });
    expect((stillDisabled.json() as TwoFactorStatusResponse).enabled).toBe(false);

    const step = totpStepAt(Date.now());
    const badCode = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/enable',
      ...auth(user.cookie),
      payload: { code: wrongSixDigitCode(setup.secret, step) },
    });
    expect(badCode.statusCode).toBe(400);
    expect(errorCode(badCode)).toBe('INVALID_TWO_FACTOR_CODE');

    const enabled = await enableTwoFactor(user, setup.secret, step);
    expect(enabled.recoveryCodes).toHaveLength(10);
    for (const code of enabled.recoveryCodes) {
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    }

    const status = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/2fa/status',
      ...auth(user.cookie),
    });
    expect(status.json()).toEqual({
      enabled: true,
      enabledAt: BASE_TIME.toISOString(),
      recoveryCodesRemaining: 10,
    } satisfies TwoFactorStatusResponse);

    const afterEnable = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    expect(afterEnable.twoFactorEnabledAt?.toISOString()).toBe(BASE_TIME.toISOString());
    expect(afterEnable.twoFactorLastUsedStep).toBe(step);
    const storedCodes = await ctx.prisma.recoveryCode.findMany({
      where: { userId: user.userId },
    });
    expect(storedCodes).toHaveLength(10);
    expect(storedCodes.every((item) => item.codeHash.startsWith('$argon2id$'))).toBe(true);
    expect(storedCodes.every((item) => item.usedAt === null)).toBe(true);

    const setupAgain = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/setup',
      ...auth(user.cookie),
      payload: { currentPassword: PASSWORD },
    });
    expect(setupAgain.statusCode).toBe(409);
    expect(errorCode(setupAgain)).toBe('TWO_FACTOR_ALREADY_ENABLED');
  });

  it('login con contraseÃ±a abre un desafÃ­o de 5 min, valida TOTP, rota la sesiÃ³n y evita replay', async () => {
    const { user, setup, step } = await setupEnabledUser();

    const login = await passwordLogin(user.email, PASSWORD, user.cookie);
    expect(login.statusCode).toBe(200);
    const loginBody = login.json() as TwoFactorRequiredResponse;
    expect(loginBody).toEqual({ twoFactorRequired: true, challengeTtlSeconds: 300 });

    // No se emite cookie de sesiÃ³n; solo la cookie httpOnly del desafÃ­o.
    expect(rawCookie(login, SESSION_COOKIE)).toBeUndefined();
    const rawChallenge = rawCookie(login, TWO_FACTOR_COOKIE_NAME);
    expect(rawChallenge).toContain('HttpOnly');
    expect(rawChallenge).toContain('SameSite=Lax');
    expect(rawChallenge).toContain('Path=/api/v1/auth');
    expect(rawChallenge).toContain('Max-Age=300');
    const challengeCookie = mustCookie(login, TWO_FACTOR_COOKIE_NAME);

    // La sesiÃ³n anterior del navegador sigue viva hasta completar el segundo factor.
    const stillOldSession = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(stillOldSession.statusCode).toBe(200);

    const noCookie = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify',
      payload: { code: generateTotpAtStep(setup.secret, step + 1) },
    });
    expect(noCookie.statusCode).toBe(401);
    expect(errorCode(noCookie)).toBe('TWO_FACTOR_CHALLENGE_EXPIRED');

    // Reutilizar el cÃ³digo de activaciÃ³n (mismo paso) se rechaza por replay.
    const replayActivation = await verifyTotp(
      challengeCookie,
      generateTotpAtStep(setup.secret, step),
    );
    expect(replayActivation.statusCode).toBe(401);
    expect(errorCode(replayActivation)).toBe('INVALID_TWO_FACTOR_CODE');
    expect((replayActivation.json() as ApiErrorBody).error.message).toContain('ya fue utilizado');

    const nextCode = generateTotpAtStep(setup.secret, step + 1);
    const verify = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify',
      cookies: {
        [TWO_FACTOR_COOKIE_NAME]: challengeCookie,
        [SESSION_COOKIE]: user.cookie,
      },
      payload: { code: nextCode },
    });
    expect(verify.statusCode).toBe(200);
    const body = verify.json() as TwoFactorVerifyResponse;
    expect(body.user.id).toBe(user.userId);
    expect(body.user.email).toBe(user.email);
    expect(body.returnTo).toBeUndefined();
    const newSessionCookie = mustCookie(verify, SESSION_COOKIE);
    expect(newSessionCookie).not.toBe(user.cookie);
    expect(rawCookie(verify, TWO_FACTOR_COOKIE_NAME)).toBeDefined();

    // La sesiÃ³n anterior se revocÃ³ y la nueva funciona.
    expect(await ctx.prisma.session.count({ where: { userId: user.userId } })).toBe(1);
    const oldMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(oldMe.statusCode).toBe(401);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(newSessionCookie),
    });
    expect(me.statusCode).toBe(200);
    expect(await ctx.prisma.twoFactorChallenge.count()).toBe(0);
    const updated = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    expect(updated.twoFactorLastUsedStep).toBe(step + 1);

    // El mismo cÃ³digo no puede reutilizarse en un desafÃ­o nuevo.
    const secondLogin = await loginChallenge(user.email);
    const replayNext = await verifyTotp(
      secondLogin.challengeCookie,
      generateTotpAtStep(setup.secret, step + 1),
    );
    expect(replayNext.statusCode).toBe(401);
    expect(errorCode(replayNext)).toBe('INVALID_TWO_FACTOR_CODE');
    expect((replayNext.json() as ApiErrorBody).error.message).toContain('ya fue utilizado');

    // El desafÃ­o ya consumido no sirve de nuevo.
    const reusedChallenge = await verifyTotp(
      challengeCookie,
      generateTotpAtStep(setup.secret, step + 2),
    );
    expect(reusedChallenge.statusCode).toBe(401);
    expect(['TWO_FACTOR_CHALLENGE_INVALID', 'TWO_FACTOR_CHALLENGE_EXPIRED']).toContain(
      errorCode(reusedChallenge),
    );
  });

  it('bloquea el desafÃ­o tras 5 intentos fallidos y lo invalida al expirar', async () => {
    const { user, setup, step } = await setupEnabledUser();
    const { setup: setup2, step: step2 } = await setupEnabledUser({
      email: 'otra@example.com',
    });

    const { challengeCookie } = await loginChallenge(user.email);
    const wrong = wrongSixDigitCode(setup.secret, step);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const res = await verifyTotp(challengeCookie, wrong);
      expect(res.statusCode).toBe(401);
      expect(errorCode(res)).toBe('INVALID_TWO_FACTOR_CODE');
      expect((res.json() as ApiErrorBody).error.message).toContain(
        `${5 - attempt} ${5 - attempt === 1 ? 'intento' : 'intentos'}`,
      );
    }

    const fifth = await verifyTotp(challengeCookie, wrong);
    expect(fifth.statusCode).toBe(429);
    expect(errorCode(fifth)).toBe('TWO_FACTOR_TOO_MANY_ATTEMPTS');
    const cleared = rawCookie(fifth, TWO_FACTOR_COOKIE_NAME);
    expect(cleared).toBeDefined();
    expect(await ctx.prisma.twoFactorChallenge.count()).toBe(0);

    const afterLock = await verifyTotp(challengeCookie, generateTotpAtStep(setup.secret, step + 1));
    expect(afterLock.statusCode).toBe(401);
    expect(errorCode(afterLock)).toBe('TWO_FACTOR_CHALLENGE_INVALID');

    // ExpiraciÃ³n a los 5 minutos.
    const expiring = await loginChallenge(setup2.accountName);
    expect(expiring.raw).toContain('Max-Age=300');
    vi.setSystemTime(new Date(BASE_TIME.getTime() + 5 * 60 * 1000 + 1000));
    const expired = await verifyTotp(
      expiring.challengeCookie,
      generateTotpAtStep(setup2.secret, step2 + 1),
    );
    expect(expired.statusCode).toBe(401);
    expect(errorCode(expired)).toBe('TWO_FACTOR_CHALLENGE_EXPIRED');
    expect(await ctx.prisma.twoFactorChallenge.count()).toBe(0);
  });

  it('acepta cÃ³digos de recuperaciÃ³n una sola vez y descuenta el contador', async () => {
    const { user, recoveryCodes, setup, step } = await setupEnabledUser();
    const firstCode = recoveryCodes[0]!;
    const secondCode = recoveryCodes[1]!;

    const firstLogin = await loginChallenge(user.email);
    const invalid = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: firstLogin.challengeCookie },
      payload: { code: 'AAAA-BBBB-CCCC' },
    });
    expect(invalid.statusCode).toBe(401);
    expect(errorCode(invalid)).toBe('INVALID_RECOVERY_CODE');

    const malformed = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: firstLogin.challengeCookie },
      payload: { code: 'corta' },
    });
    expect(malformed.statusCode).toBe(400);
    expect(errorCode(malformed)).toBe('VALIDATION_ERROR');

    const altFormat = firstCode.toLowerCase().replace(/-/g, ' ');
    const success = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: firstLogin.challengeCookie },
      payload: { code: altFormat },
    });
    expect(success.statusCode).toBe(200);
    const body = success.json() as TwoFactorVerifyResponse;
    expect(body.user.id).toBe(user.userId);
    expect(body.returnTo).toBeUndefined();
    const sessionCookie = mustCookie(success, SESSION_COOKIE);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(sessionCookie),
    });
    expect(me.statusCode).toBe(200);

    const status = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/2fa/status',
      ...auth(sessionCookie),
    });
    expect((status.json() as TwoFactorStatusResponse).recoveryCodesRemaining).toBe(9);
    expect(
      await ctx.prisma.recoveryCode.count({ where: { userId: user.userId, usedAt: null } }),
    ).toBe(9);

    // El mismo cÃ³digo no funciona otra vez.
    const secondLogin = await loginChallenge(user.email);
    const reused = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: secondLogin.challengeCookie },
      payload: { code: firstCode },
    });
    expect(reused.statusCode).toBe(401);
    expect(errorCode(reused)).toBe('INVALID_RECOVERY_CODE');

    const secondSuccess = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: secondLogin.challengeCookie },
      payload: { code: secondCode },
    });
    expect(secondSuccess.statusCode).toBe(200);

    // Tras los cÃ³digos de recuperaciÃ³n, un TOTP vÃ¡lido sigue funcionando.
    const thirdLogin = await loginChallenge(user.email);
    const asTotp = await verifyTotp(
      thirdLogin.challengeCookie,
      generateTotpAtStep(setup.secret, step + 1),
    );
    expect(asTotp.statusCode).toBe(200);
  });

  it('regenerar y desactivar exigen re-autenticaciÃ³n y revocan los cÃ³digos anteriores', async () => {
    const { user, setup, recoveryCodes, step } = await setupEnabledUser();

    // Iniciamos una sesiÃ³n nueva completando 2FA: nace sin re-autenticaciÃ³n explÃ­cita.
    const login = await loginChallenge(user.email);
    const verify = await verifyTotp(
      login.challengeCookie,
      generateTotpAtStep(setup.secret, step + 1),
    );
    expect(verify.statusCode).toBe(200);
    const freshSession = mustCookie(verify, SESSION_COOKIE);

    const regenNoReauth = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/recovery-codes/regenerate',
      ...auth(freshSession),
      payload: {},
    });
    expect(regenNoReauth.statusCode).toBe(403);
    expect(errorCode(regenNoReauth)).toBe('REAUTH_REQUIRED');

    const regenWrongPassword = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/recovery-codes/regenerate',
      ...auth(freshSession),
      payload: { currentPassword: 'incorrecta' },
    });
    expect(regenWrongPassword.statusCode).toBe(400);
    expect(errorCode(regenWrongPassword)).toBe('INVALID_CURRENT_PASSWORD');

    const regenerated = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/recovery-codes/regenerate',
      ...auth(freshSession),
      payload: { currentPassword: PASSWORD },
    });
    expect(regenerated.statusCode).toBe(200);
    const newCodes = (regenerated.json() as TwoFactorRecoveryCodesResponse).recoveryCodes;
    expect(newCodes).toHaveLength(10);
    expect(newCodes.some((code) => recoveryCodes.includes(code))).toBe(false);
    expect(await ctx.prisma.recoveryCode.count({ where: { userId: user.userId } })).toBe(10);

    // Un cÃ³digo viejo ya no sirve; uno nuevo sÃ­.
    const oldCodeLogin = await loginChallenge(user.email);
    const oldCodeAttempt = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: oldCodeLogin.challengeCookie },
      payload: { code: recoveryCodes[0]! },
    });
    expect(oldCodeAttempt.statusCode).toBe(401);
    expect(errorCode(oldCodeAttempt)).toBe('INVALID_RECOVERY_CODE');

    const newCodeLogin = await loginChallenge(user.email);
    const newCodeAttempt = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/verify-recovery',
      cookies: { [TWO_FACTOR_COOKIE_NAME]: newCodeLogin.challengeCookie },
      payload: { code: newCodes[0]! },
    });
    expect(newCodeAttempt.statusCode).toBe(200);
    const latestSession = mustCookie(newCodeAttempt, SESSION_COOKIE);

    const disableNoReauth = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/disable',
      ...auth(latestSession),
      payload: {},
    });
    expect(disableNoReauth.statusCode).toBe(403);
    expect(errorCode(disableNoReauth)).toBe('REAUTH_REQUIRED');

    const disableWrong = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/disable',
      ...auth(latestSession),
      payload: { currentPassword: 'incorrecta' },
    });
    expect(disableWrong.statusCode).toBe(400);
    expect(errorCode(disableWrong)).toBe('INVALID_CURRENT_PASSWORD');

    const disabled = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/disable',
      ...auth(latestSession),
      payload: { currentPassword: PASSWORD },
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json()).toEqual({ enabled: false });

    const stored = await ctx.prisma.user.findUniqueOrThrow({ where: { id: user.userId } });
    expect(stored.twoFactorSecretCiphertext).toBeNull();
    expect(stored.twoFactorEnabledAt).toBeNull();
    expect(stored.twoFactorLastUsedStep).toBeNull();
    expect(await ctx.prisma.recoveryCode.count({ where: { userId: user.userId } })).toBe(0);
    expect(await ctx.prisma.twoFactorChallenge.count()).toBe(0);

    const status = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/2fa/status',
      ...auth(latestSession),
    });
    expect(status.json()).toEqual({
      enabled: false,
      enabledAt: null,
      recoveryCodesRemaining: 0,
    } satisfies TwoFactorStatusResponse);

    // El login por contraseÃ±a vuelve a emitir sesiÃ³n directamente.
    const loginAfterDisable = await passwordLogin(user.email);
    expect(loginAfterDisable.statusCode).toBe(200);
    const loginBody = loginAfterDisable.json() as LoginResponse;
    expect('user' in loginBody).toBe(true);
    expect(mustCookie(loginAfterDisable, SESSION_COOKIE)).toBeTruthy();
    expect(rawCookie(loginAfterDisable, TWO_FACTOR_COOKIE_NAME)).toBeUndefined();
  });
});

describe('2FA con Google OAuth y re-autenticaciÃ³n', () => {
  it('permite activar 2FA en cuenta solo-Google tras re-autenticar con Google y luego pide TOTP', async () => {
    mockGoogleFetch({
      profile: {
        sub: 'google-sub-1',
        email: 'google@example.com',
        email_verified: true,
        name: 'Usuario Google',
      },
    });
    const firstFlow = await startGoogleFlow();
    const firstCallback = await googleCallback(
      { code: 'code-1', state: firstFlow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: firstFlow.stateCookie },
    );
    expect(firstCallback.statusCode).toBe(302);
    const sessionCookie = mustCookie(firstCallback, SESSION_COOKIE);

    // Sin re-autenticaciÃ³n, setup falla con REAUTH_REQUIRED.
    const setupWithoutReauth = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/setup',
      ...auth(sessionCookie),
      payload: {},
    });
    expect(setupWithoutReauth.statusCode).toBe(403);
    expect(errorCode(setupWithoutReauth)).toBe('REAUTH_REQUIRED');

    // Iniciar re-autenticaciÃ³n sin sesiÃ³n redirige al login sin iniciar OAuth.
    const noSessionReauth = await startGoogleFlow({
      mode: 'reauth',
      returnTo: '/ajustes?tab=seguridad',
    });
    expect(noSessionReauth.response.statusCode).toBe(302);
    expect(noSessionReauth.location).toBe(`${WEB_ORIGIN}/login`);
    expect(noSessionReauth.stateCookie).toBeFalsy();

    // Flujo de re-autenticaciÃ³n con la sesiÃ³n activa.
    const reauthFlow = await startGoogleFlow({
      mode: 'reauth',
      returnTo: '/ajustes?tab=seguridad',
      sessionCookie,
    });
    expect(reauthFlow.response.statusCode).toBe(302);
    expect(reauthFlow.state).toBeTruthy();
    expect(reauthFlow.stateCookie).toBeTruthy();
    const reauthCallback = await googleCallback(
      { code: 'reauth-code', state: reauthFlow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: reauthFlow.stateCookie, [SESSION_COOKIE]: sessionCookie },
    );
    expect(reauthCallback.statusCode).toBe(302);
    expect(reauthCallback.headers.location).toBe(`${WEB_ORIGIN}/ajustes?tab=seguridad&reauth=1`);
    const reauthSession = await ctx.prisma.session.findFirstOrThrow({
      where: {
        userId: (
          await ctx.prisma.user.findUniqueOrThrow({ where: { email: 'google@example.com' } })
        ).id,
      },
    });
    expect(reauthSession.reauthenticatedAt).not.toBeNull();

    // Ahora setup no necesita contraseÃ±a (cuenta solo-Google).
    const setup = await setupTwoFactor(
      {
        ...(await sessionFromCookie(sessionCookie)),
      },
      null,
    );
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/);
    const step = totpStepAt(Date.now());
    const enable = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/2fa/enable',
      ...auth(sessionCookie),
      payload: { code: generateTotpAtStep(setup.secret, step) },
    });
    expect(enable.statusCode).toBe(200);
    const recoveryCodes = (enable.json() as TwoFactorRecoveryCodesResponse).recoveryCodes;
    expect(recoveryCodes).toHaveLength(10);

    // Un login nuevo con Google ya no emite sesiÃ³n: redirige al paso de 2FA.
    const loginFlow = await startGoogleFlow({ returnTo: '/metas?ver=activas' });
    const loginCallback = await googleCallback(
      { code: 'code-2', state: loginFlow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: loginFlow.stateCookie },
    );
    expect(loginCallback.statusCode).toBe(302);
    expect(loginCallback.headers.location).toBe(`${WEB_ORIGIN}/login?twoFactor=1`);
    expect(rawCookie(loginCallback, SESSION_COOKIE)).toBeUndefined();
    const challengeCookie = mustCookie(loginCallback, TWO_FACTOR_COOKIE_NAME);
    expect(await ctx.prisma.twoFactorChallenge.count()).toBe(1);

    const verify = await verifyTotp(challengeCookie, generateTotpAtStep(setup.secret, step + 1));
    expect(verify.statusCode).toBe(200);
    const body = verify.json() as TwoFactorVerifyResponse;
    expect(body.user.email).toBe('google@example.com');
    expect(body.returnTo).toBe('/metas?ver=activas');
    expect(mustCookie(verify, SESSION_COOKIE)).toBeTruthy();
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(mustCookie(verify, SESSION_COOKIE)),
    });
    expect(me.statusCode).toBe(200);
  });

  it('rechaza la re-autenticaciÃ³n con Google si la identidad no coincide', async () => {
    mockGoogleFetch({
      profile: {
        sub: 'google-sub-1',
        email: 'google@example.com',
        email_verified: true,
        name: 'Usuario Google',
      },
    });
    const firstFlow = await startGoogleFlow();
    const firstCallback = await googleCallback(
      { code: 'code-1', state: firstFlow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: firstFlow.stateCookie },
    );
    const sessionCookie = mustCookie(firstCallback, SESSION_COOKIE);
    const user = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'google@example.com' },
    });
    expect(await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } })).toMatchObject(
      {
        reauthenticatedAt: null,
      },
    );

    mockGoogleFetch({
      profile: {
        sub: 'google-sub-otro',
        email: 'otro@example.com',
        email_verified: true,
        name: 'Otro',
      },
    });
    const reauthFlow = await startGoogleFlow({
      mode: 'reauth',
      returnTo: '/ajustes?tab=seguridad',
      sessionCookie,
    });
    const mismatch = await googleCallback(
      { code: 'reauth-code', state: reauthFlow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: reauthFlow.stateCookie, [SESSION_COOKIE]: sessionCookie },
    );
    expect(mismatch.statusCode).toBe(302);
    expect(mismatch.headers.location).toBe(
      `${WEB_ORIGIN}/ajustes?tab=seguridad&reauthError=google_mismatch`,
    );
    const reloaded = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.id } });
    expect(reloaded.reauthenticatedAt).toBeNull();
  });
});

async function sessionFromCookie(cookie: string): Promise<TestUser> {
  const me = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/auth/me',
    ...auth(cookie),
  });
  if (me.statusCode !== 200) throw new Error(`sesiÃ³n invÃ¡lida: ${me.statusCode} ${me.body}`);
  const body = me.json() as SessionResponse;
  return {
    cookie,
    rawCookie: `${SESSION_COOKIE}=${cookie}`,
    userId: body.user.id,
    email: body.user.email,
    name: body.user.name,
    body,
  };
}
