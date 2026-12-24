import { createHash } from 'node:crypto';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_RULE,
  type ApiErrorBody,
  type AuthProvidersResponse,
  type SessionResponse,
} from '@ahorritosrd/shared';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE_STATE_COOKIE_NAME } from '../src/env';
import {
  SESSION_COOKIE,
  auth,
  closeTestApp,
  createTestApp,
  readCookie,
  registerUser,
  resetDatabase,
  type TestContext,
} from './helpers';

const WEB_ORIGIN = 'http://localhost:5173';
const GOOGLE_REDIRECT_URI = `${WEB_ORIGIN}/api/v1/auth/google/callback`;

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
  await resetDatabase(ctx.prisma);
});

afterEach(() => {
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

interface GoogleMockOptions {
  tokenStatus?: number;
  userinfoStatus?: number;
  profile?: {
    sub: string;
    email: string;
    email_verified: boolean;
    name?: string;
  };
}

interface RecordedFetch {
  url: string;
  init: RequestInit | undefined;
}

function mockGoogleFetch(options: GoogleMockOptions = {}) {
  const calls: RecordedFetch[] = [];
  const profile = options.profile ?? {
    sub: 'google-sub-123',
    email: 'nuevo@example.com',
    email_verified: true,
    name: 'Nuevo Usuario',
  };

  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });

    if (url === 'https://oauth2.googleapis.com/token') {
      const status = options.tokenStatus ?? 200;
      return new Response(
        JSON.stringify(
          status === 200
            ? { access_token: 'google-access-token', token_type: 'Bearer', expires_in: 3600 }
            : { error: 'invalid_grant', error_description: 'Bad code' },
        ),
        { status, headers: { 'Content-Type': 'application/json' } },
      );
    }

    if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
      const status = options.userinfoStatus ?? 200;
      return new Response(JSON.stringify(status === 200 ? profile : { error: 'invalid_token' }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    throw new Error(`Fetch inesperado a ${url}`);
  });

  vi.stubGlobal('fetch', fetchMock);
  return { fetchMock, calls };
}

interface StartedFlow {
  authUrl: URL;
  state: string;
  stateCookie: string;
  rawStateCookie: string;
  response: LightMyRequestResponse;
}

async function startGoogleFlow(returnTo = '/'): Promise<StartedFlow> {
  const query = new URLSearchParams();
  if (returnTo !== '/') query.set('returnTo', returnTo);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/auth/google${suffix}`,
    headers: { referer: `${WEB_ORIGIN}/login` },
  });
  const location = String(response.headers.location ?? '');
  const authUrl = new URL(location);
  const state = authUrl.searchParams.get('state') ?? '';
  const stateCookie = readCookie(response, GOOGLE_STATE_COOKIE_NAME) ?? '';
  const rawStateCookie = rawCookie(response, GOOGLE_STATE_COOKIE_NAME) ?? '';
  return { authUrl, state, stateCookie, rawStateCookie, response };
}

async function googleCallback(
  query: Record<string, string>,
  cookies: Record<string, string>,
  extraHeaders: Record<string, string> = {},
) {
  const params = new URLSearchParams(query);
  return ctx.app.inject({
    method: 'GET',
    url: `/api/v1/auth/google/callback?${params.toString()}`,
    cookies,
    headers: extraHeaders,
  });
}

describe('GET /api/v1/auth/providers', () => {
  it('indica que Google está disponible cuando hay credenciales configuradas', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/providers' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ google: true } satisfies AuthProvidersResponse);
  });

  it('indica que Google no está disponible sin credenciales y evita iniciar el flujo', async () => {
    const plain = await createTestApp({
      allowedOrigins: [WEB_ORIGIN],
      googleClientId: undefined,
      googleClientSecret: undefined,
      googleRedirectUri: undefined,
    });
    try {
      const providers = await plain.app.inject({ method: 'GET', url: '/api/v1/auth/providers' });
      expect(providers.json()).toEqual({ google: false } satisfies AuthProvidersResponse);

      const start = await plain.app.inject({
        method: 'GET',
        url: '/api/v1/auth/google',
        headers: { referer: `${WEB_ORIGIN}/login` },
      });
      expect(start.statusCode).toBe(302);
      expect(start.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_unavailable`);
      expect(rawCookie(start, GOOGLE_STATE_COOKIE_NAME)).toBeUndefined();
    } finally {
      await closeTestApp(plain);
    }
  });

  it('oculta Google en orígenes HTTP que Google no acepta (IP LAN sin HTTPS)', async () => {
    const lan = await createTestApp({
      allowedOrigins: [WEB_ORIGIN, 'http://10.0.0.50:5173'],
      googleClientId: 'test-client-id',
      googleClientSecret: 'test-client-secret',
      googleRedirectUri: undefined,
    });
    try {
      const providers = await lan.app.inject({
        method: 'GET',
        url: '/api/v1/auth/providers',
        headers: { referer: 'http://10.0.0.50:5173/login' },
      });
      expect(providers.json()).toEqual({ google: false } satisfies AuthProvidersResponse);

      const start = await lan.app.inject({
        method: 'GET',
        url: '/api/v1/auth/google',
        headers: { referer: 'http://10.0.0.50:5173/login' },
      });
      expect(start.statusCode).toBe(302);
      expect(start.headers.location).toBe(
        'http://10.0.0.50:5173/login?authError=google_unavailable',
      );

      // En localhost sí se permite el flujo (Google admite http://localhost).
      const localhostProviders = await lan.app.inject({
        method: 'GET',
        url: '/api/v1/auth/providers',
        headers: { referer: `${WEB_ORIGIN}/login` },
      });
      expect(localhostProviders.json()).toEqual({ google: true } satisfies AuthProvidersResponse);
    } finally {
      await closeTestApp(lan);
    }
  });
});

describe('GET /api/v1/auth/google', () => {
  it('redirige a Google con Authorization Code + PKCE y guarda state en cookie httpOnly', async () => {
    const flow = await startGoogleFlow();

    expect(flow.response.statusCode).toBe(302);
    expect(flow.authUrl.origin + flow.authUrl.pathname).toBe(
      'https://accounts.google.com/o/oauth2/v2/auth',
    );
    expect(flow.authUrl.searchParams.get('client_id')).toBe('test-client-id');
    expect(flow.authUrl.searchParams.get('redirect_uri')).toBe(GOOGLE_REDIRECT_URI);
    expect(flow.authUrl.searchParams.get('response_type')).toBe('code');
    expect(flow.authUrl.searchParams.get('scope')).toBe('openid email profile');
    expect(flow.authUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(flow.authUrl.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(flow.authUrl.searchParams.get('prompt')).toBe('select_account');
    expect(flow.state).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(flow.stateCookie).toBeTruthy();
    expect(flow.rawStateCookie).toContain('HttpOnly');
    expect(flow.rawStateCookie).toContain('SameSite=Lax');
    expect(flow.rawStateCookie).toContain('Path=/api/v1/auth/google');
  });
});

describe('GET /api/v1/auth/google/callback', () => {
  it('crea una cuenta solo-Google, su perfil, categorías y sesión; redirige a returnTo', async () => {
    const { fetchMock, calls } = mockGoogleFetch({
      profile: {
        sub: 'google-sub-123',
        email: 'NUEVO@Example.com',
        email_verified: true,
        name: '  Nuevo   Usuario  ',
      },
    });
    const flow = await startGoogleFlow('/metas?ver=activas');

    const res = await googleCallback(
      { code: 'auth-code-123', state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/metas?ver=activas`);

    expect(calls).toHaveLength(2);
    const tokenCall = calls[0]!;
    expect(tokenCall.url).toBe('https://oauth2.googleapis.com/token');
    const tokenBody = new URLSearchParams(String(tokenCall.init?.body));
    expect(tokenBody.get('grant_type')).toBe('authorization_code');
    expect(tokenBody.get('code')).toBe('auth-code-123');
    expect(tokenBody.get('client_id')).toBe('test-client-id');
    expect(tokenBody.get('client_secret')).toBe('test-client-secret');
    expect(tokenBody.get('redirect_uri')).toBe(GOOGLE_REDIRECT_URI);

    const verifier = tokenBody.get('code_verifier') ?? '';
    expect(createHash('sha256').update(verifier).digest('base64url')).toBe(
      flow.authUrl.searchParams.get('code_challenge'),
    );

    const userinfoCall = calls[1]!;
    expect(userinfoCall.url).toBe('https://www.googleapis.com/oauth2/v3/userinfo');
    expect(new Headers(userinfoCall.init?.headers).get('authorization')).toBe(
      'Bearer google-access-token',
    );

    const sessionCookie = readCookie(res);
    expect(sessionCookie).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const user = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'nuevo@example.com' },
      include: { profile: true },
    });
    expect(user.name).toBe('Nuevo Usuario');
    expect(user.googleId).toBe('google-sub-123');
    expect(user.passwordHash).toBeNull();
    expect(user.profile).not.toBeNull();
    const categories = await ctx.prisma.category.findMany({ where: { userId: user.id } });
    expect(categories).toHaveLength(DEFAULT_CATEGORIES.length);

    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(sessionCookie!),
    });
    expect(me.statusCode).toBe(200);
    const body = me.json() as SessionResponse;
    expect(body.user).toMatchObject({
      name: 'Nuevo Usuario',
      email: 'nuevo@example.com',
      hasPassword: false,
      googleLinked: true,
    });
    expect(body.profile.onboardingCompleted).toBe(false);

    // Una cuenta creada con Google pasa por el mismo onboarding con ahorro previo.
    const onboarding = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: {
          monthlyNetIncomeCents: 4_800_000,
          incomeType: 'FIXED',
          frequency: 'SEMIMONTHLY',
          firstPayDay: 15,
          rule: DEFAULT_RULE,
          ruleMode: 'STRICT',
        },
        hasPriorSavings: true,
        goal: {
          name: 'Fondo de emergencia',
          targetCents: 2_000_000,
          initialContributionCents: 500_000,
        },
      },
      ...auth(sessionCookie!),
    });
    expect(onboarding.statusCode).toBe(200);
    const goal = await ctx.prisma.goal.findFirstOrThrow({
      where: { userId: user.id },
      include: { contributions: true },
    });
    expect(goal.status).toBe('ACTIVE');
    expect(goal.contributions).toHaveLength(1);
    expect(goal.contributions[0]).toMatchObject({
      amountCents: 500_000,
      isInitial: true,
    });

    // Una cuenta solo-Google no puede entrar con contraseña ni cambiar contraseña local.
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'nuevo@example.com', password: 'cualquier123' },
    });
    expect(login.statusCode).toBe(401);
    expect((login.json() as ApiErrorBody).error.code).toBe('INVALID_CREDENTIALS');

    const change = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      ...auth(sessionCookie!),
      payload: { currentPassword: 'cualquier123', newPassword: 'nuevaClave123' },
    });
    expect(change.statusCode).toBe(400);
    expect((change.json() as ApiErrorBody).error.code).toBe('PASSWORD_NOT_SET');
  });

  it('vincula Google a una cuenta local existente con el mismo correo verificado', async () => {
    const local = await registerUser(ctx.app, {
      name: 'Ana Pérez',
      email: 'ana@example.com',
      password: 'secreto123',
    });
    mockGoogleFetch({
      profile: {
        sub: 'google-ana',
        email: 'ana@example.com',
        email_verified: true,
        name: 'Ana desde Google',
      },
    });
    const flow = await startGoogleFlow();

    const res = await googleCallback(
      { code: 'code-ana', state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );

    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/`);
    const newCookie = readCookie(res);
    expect(newCookie).toBeTruthy();

    expect(await ctx.prisma.user.count()).toBe(1);
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: local.userId } });
    expect(user.googleId).toBe('google-ana');
    expect(user.name).toBe('Ana Pérez');
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);

    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(newCookie!),
    });
    expect(me.statusCode).toBe(200);
    expect((me.json() as SessionResponse).user).toMatchObject({
      id: local.userId,
      hasPassword: true,
      googleLinked: true,
    });

    // La contraseña local sigue funcionando después de vincular Google.
    const passwordLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ana@example.com', password: 'secreto123' },
    });
    expect(passwordLogin.statusCode).toBe(200);

    // Y el inicio con Google reutiliza la misma cuenta.
    const flow2 = await startGoogleFlow();
    const res2 = await googleCallback(
      { code: 'code-ana-2', state: flow2.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow2.stateCookie },
    );
    expect(res2.headers.location).toBe(`${WEB_ORIGIN}/`);
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('reutiliza la cuenta de Google existente y rota la sesión previa del navegador', async () => {
    mockGoogleFetch({
      profile: {
        sub: 'google-repetido',
        email: 'repetido@example.com',
        email_verified: true,
        name: 'Usuario Repetido',
      },
    });

    const flow1 = await startGoogleFlow();
    const first = await googleCallback(
      { code: 'code-1', state: flow1.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow1.stateCookie },
    );
    const firstCookie = readCookie(first)!;
    const created = await ctx.prisma.user.findUniqueOrThrow({
      where: { email: 'repetido@example.com' },
    });

    const flow2 = await startGoogleFlow();
    const second = await googleCallback(
      { code: 'code-2', state: flow2.state },
      {
        [GOOGLE_STATE_COOKIE_NAME]: flow2.stateCookie,
        [SESSION_COOKIE]: firstCookie,
      },
    );
    const secondCookie = readCookie(second);
    expect(secondCookie).toBeTruthy();
    expect(secondCookie).not.toBe(firstCookie);

    expect(await ctx.prisma.user.count()).toBe(1);
    expect(await ctx.prisma.session.count({ where: { userId: created.id } })).toBe(1);

    const oldMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(firstCookie),
    });
    expect(oldMe.statusCode).toBe(401);
    const newMe = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(secondCookie!),
    });
    expect(newMe.statusCode).toBe(200);
    expect((newMe.json() as SessionResponse).user.id).toBe(created.id);
  });

  it('rechaza state inválido o cookie de state ausente sin llamar a Google', async () => {
    const { fetchMock } = mockGoogleFetch();
    const flow = await startGoogleFlow();

    const wrongState = await googleCallback(
      { code: 'code', state: 'state-falso' },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );
    expect(wrongState.statusCode).toBe(302);
    expect(wrongState.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_state`);

    const noCookie = await googleCallback({ code: 'code', state: flow.state }, {});
    expect(noCookie.statusCode).toBe(302);
    expect(noCookie.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_state`);

    const noCode = await googleCallback(
      { state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );
    expect(noCode.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_failed`);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(await ctx.prisma.user.count()).toBe(0);
    expect(await ctx.prisma.session.count()).toBe(0);
  });

  it('informa cuando la persona cancela en Google', async () => {
    const { fetchMock } = mockGoogleFetch();
    const flow = await startGoogleFlow();

    const res = await googleCallback(
      { error: 'access_denied', state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_cancelled`);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rechaza correos de Google no verificados', async () => {
    const { fetchMock } = mockGoogleFetch({
      profile: {
        sub: 'google-unverified',
        email: 'sinverificar@example.com',
        email_verified: false,
        name: 'Sin Verificar',
      },
    });
    const flow = await startGoogleFlow();

    const res = await googleCallback(
      { code: 'code', state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_email_unverified`);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('maneja fallos al canjear el código o consultar el perfil de Google', async () => {
    const failedToken = mockGoogleFetch({ tokenStatus: 400 });
    const flow1 = await startGoogleFlow();
    const res1 = await googleCallback(
      { code: 'code-malo', state: flow1.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow1.stateCookie },
    );
    expect(res1.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_failed`);
    expect(failedToken.fetchMock).toHaveBeenCalledTimes(1);

    vi.unstubAllGlobals();
    const failedUserinfo = mockGoogleFetch({ userinfoStatus: 500 });
    const flow2 = await startGoogleFlow();
    const res2 = await googleCallback(
      { code: 'code-bueno', state: flow2.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow2.stateCookie },
    );
    expect(res2.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_failed`);
    expect(failedUserinfo.fetchMock).toHaveBeenCalledTimes(2);
    expect(await ctx.prisma.user.count()).toBe(0);
  });

  it('evita sobrescribir una cuenta ya vinculada a otra identidad de Google', async () => {
    const local = await registerUser(ctx.app, {
      name: 'Ana Pérez',
      email: 'conflicto@example.com',
      password: 'secreto123',
    });
    await ctx.prisma.user.update({ where: { id: local.userId }, data: { googleId: 'google-a' } });
    mockGoogleFetch({
      profile: {
        sub: 'google-b',
        email: 'conflicto@example.com',
        email_verified: true,
        name: 'Otra Identidad',
      },
    });
    const flow = await startGoogleFlow();

    const res = await googleCallback(
      { code: 'code', state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/login?authError=google_conflict`);

    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: local.userId } });
    expect(user.googleId).toBe('google-a');
    expect(await ctx.prisma.session.count({ where: { userId: local.userId } })).toBe(1);
  });

  it('no permite redirecciones abiertas mediante returnTo', async () => {
    mockGoogleFetch();
    const flow = await startGoogleFlow('https://evil.example/robar');

    const res = await googleCallback(
      { code: 'code', state: flow.state },
      { [GOOGLE_STATE_COOKIE_NAME]: flow.stateCookie },
    );
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe(`${WEB_ORIGIN}/`);
  });
});
