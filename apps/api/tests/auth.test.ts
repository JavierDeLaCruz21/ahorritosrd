import {
  DEFAULT_CATEGORIES,
  DEFAULT_RULE,
  type ApiErrorBody,
  type SessionResponse,
} from '@ahorritosrd/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hashToken } from '../src/lib/auth';
import {
  auth,
  closeTestApp,
  createTestApp,
  readCookie,
  rawSessionCookie,
  registerUser,
  resetDatabase,
  type TestContext,
} from './helpers';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await closeTestApp(ctx);
});

beforeEach(async () => {
  await resetDatabase(ctx.prisma);
});

describe('POST /api/v1/auth/register', () => {
  it('crea la cuenta, el perfil por defecto (50/30/20), las categorías y una sesión con cookie httpOnly', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: '  Ana Pérez  ', email: '  Ana@Example.com ', password: 'secreto123' },
    });

    expect(res.statusCode).toBe(201);
    const body = res.json() as SessionResponse;
    expect(body.user).toMatchObject({ name: 'Ana Pérez', email: 'ana@example.com' });
    expect(body.user.id).toBeTruthy();
    expect(body.user).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(body)).not.toContain('secreto123');

    expect(body.profile).toEqual({
      monthlyNetIncomeCents: 0,
      incomeType: 'FIXED',
      frequency: 'SEMIMONTHLY',
      firstPayDay: 15,
      rule: DEFAULT_RULE,
      ruleMode: 'STRICT',
      onboardingCompleted: false,
    });

    // Cookie: opaca (43 chars base64url = 256 bits), HttpOnly, SameSite=Lax, 30 días.
    const rawCookie = rawSessionCookie(res);
    expect(rawCookie).toBeDefined();
    expect(rawCookie).toMatch(/^ahorritosrd_session=[A-Za-z0-9_-]{43};/);
    expect(rawCookie).toMatch(/HttpOnly/i);
    expect(rawCookie).toMatch(/SameSite=Lax/i);
    expect(rawCookie).toMatch(/Path=\//);
    expect(rawCookie).toMatch(/Max-Age=2592000/);
    expect(rawCookie).not.toMatch(/Secure/);

    // En la base solo se guarda el hash SHA-256 del token.
    const token = readCookie(res)!;
    const sessions = await ctx.prisma.session.findMany();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.tokenHash).toBe(hashToken(token));
    expect(sessions[0]!.tokenHash).not.toBe(token);
    expect(sessions[0]!.tokenHash).toHaveLength(64);

    // La contraseña se guarda con Argon2id (nunca en claro).
    const user = await ctx.prisma.user.findUniqueOrThrow({ where: { id: body.user.id } });
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(user.passwordHash).not.toContain('secreto123');

    // Categorías por defecto creadas.
    const categories = await ctx.prisma.category.findMany({ where: { userId: body.user.id } });
    expect(categories).toHaveLength(DEFAULT_CATEGORIES.length);
    expect(categories.every((category) => category.isSystem)).toBe(true);
  });

  it('rechaza un correo ya registrado sin distinguir mayúsculas (409 EMAIL_TAKEN)', async () => {
    await registerUser(ctx.app, { email: 'ana@example.com' });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'Otra Ana', email: 'ANA@example.com', password: 'otraClave123' },
    });

    expect(res.statusCode).toBe(409);
    expect((res.json() as ApiErrorBody).error.code).toBe('EMAIL_TAKEN');
    expect(await ctx.prisma.user.count()).toBe(1);
  });

  it('valida los datos con mensajes legibles en español (400 VALIDATION_ERROR)', async () => {
    const cases = [
      { name: 'A', email: 'ana@example.com', password: 'secreto123' },
      { name: 'Ana', email: 'no-es-un-correo', password: 'secreto123' },
      { name: 'Ana', email: 'ana@example.com', password: 'corta' },
      {},
    ];
    for (const payload of cases) {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/register', payload });
      expect(res.statusCode).toBe(400);
      const body = res.json() as ApiErrorBody;
      expect(body.error.code).toBe('VALIDATION_ERROR');
      expect(body.error.message.length).toBeGreaterThan(3);
    }
  });

  it('responde 400 si el cuerpo no es JSON válido', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      headers: { 'content-type': 'application/json' },
      payload: '{"name": "Ana", ',
    });
    expect(res.statusCode).toBe(400);
    const body = res.json() as ApiErrorBody;
    expect(body.error.message).toBe('El cuerpo de la solicitud no es JSON válido');
  });
});

describe('login y sesiones', () => {
  it('rechaza credenciales inválidas con el mismo mensaje para correo inexistente y contraseña incorrecta', async () => {
    await registerUser(ctx.app, { email: 'ana@example.com' });

    const wrongPassword = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ana@example.com', password: 'incorrecta' },
    });
    const unknownEmail = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'nadie@example.com', password: 'incorrecta' },
    });

    expect(wrongPassword.statusCode).toBe(401);
    expect(unknownEmail.statusCode).toBe(401);
    expect(wrongPassword.json()).toEqual(unknownEmail.json());
    expect((wrongPassword.json() as ApiErrorBody).error.code).toBe('INVALID_CREDENTIALS');
    expect(rawSessionCookie(wrongPassword)).toBeUndefined();
  });

  it('inicia sesión (correo sin distinguir mayúsculas) y rota el token: la sesión anterior queda revocada', async () => {
    const registered = await registerUser(ctx.app, { email: 'ana@example.com' });

    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ANA@Example.com', password: 'secreto123' },
      ...auth(registered.cookie),
    });

    expect(login.statusCode).toBe(200);
    const body = login.json() as SessionResponse;
    expect(body.user.email).toBe('ana@example.com');
    const newCookie = readCookie(login);
    expect(newCookie).toBeDefined();
    expect(newCookie).not.toBe(registered.cookie);

    const oldSession = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(registered.cookie),
    });
    expect(oldSession.statusCode).toBe(401);

    const newSession = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(newCookie!),
    });
    expect(newSession.statusCode).toBe(200);
    expect((newSession.json() as SessionResponse).user.id).toBe(registered.userId);

    // Solo queda una sesión activa para la usuaria.
    expect(await ctx.prisma.session.count({ where: { userId: registered.userId } })).toBe(1);
  });

  it('GET /auth/me exige sesión y devuelve usuario + perfil con ella', async () => {
    const anonymous = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me' });
    expect(anonymous.statusCode).toBe(401);
    expect((anonymous.json() as ApiErrorBody).error.code).toBe('UNAUTHORIZED');

    const bogus = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth('token-inventado'),
    });
    expect(bogus.statusCode).toBe(401);

    const user = await registerUser(ctx.app);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toEqual(user.body);
  });

  it('logout revoca la sesión, borra la cookie y es idempotente', async () => {
    const user = await registerUser(ctx.app);

    const logout = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      ...auth(user.cookie),
    });
    expect(logout.statusCode).toBe(204);
    const cleared = rawSessionCookie(logout);
    expect(cleared).toBeDefined();
    expect(cleared).toMatch(/^ahorritosrd_session=;/);
    expect(cleared).toMatch(/Max-Age=0|Expires=Thu, 01 Jan 1970/i);

    expect(await ctx.prisma.session.count()).toBe(0);
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(me.statusCode).toBe(401);

    const again = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/logout' });
    expect(again.statusCode).toBe(204);
  });

  it('ignora y limpia una cookie de sesión expirada', async () => {
    const user = await registerUser(ctx.app);
    await ctx.prisma.session.updateMany({
      where: { userId: user.userId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(res.statusCode).toBe(401);
    expect(rawSessionCookie(res)).toMatch(/^ahorritosrd_session=;/);
    expect(await ctx.prisma.session.count({ where: { userId: user.userId } })).toBe(0);
  });

  it('renueva la sesión deslizante como máximo una vez por hora', async () => {
    const user = await registerUser(ctx.app);
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const fiveDays = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
    await ctx.prisma.session.updateMany({
      where: { userId: user.userId },
      data: { lastUsedAt: twoHoursAgo, expiresAt: fiveDays },
    });

    const first = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(first.statusCode).toBe(200);
    expect(readCookie(first)).toBe(user.cookie);

    const session = await ctx.prisma.session.findFirstOrThrow({ where: { userId: user.userId } });
    expect(session.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
    expect(session.lastUsedAt.getTime()).toBeGreaterThan(Date.now() - 60_000);

    // Inmediatamente después no vuelve a escribir ni a reenviar la cookie.
    const second = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(user.cookie),
    });
    expect(second.statusCode).toBe(200);
    expect(rawSessionCookie(second)).toBeUndefined();
  });
});

describe('POST /api/v1/auth/change-password', () => {
  it('exige la contraseña actual correcta y que la nueva sea distinta', async () => {
    const user = await registerUser(ctx.app);

    const wrong = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      payload: { currentPassword: 'no-es-esta', newPassword: 'nuevaClave123' },
      ...auth(user.cookie),
    });
    expect(wrong.statusCode).toBe(400);
    expect((wrong.json() as ApiErrorBody).error.code).toBe('INVALID_CURRENT_PASSWORD');

    const same = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      payload: { currentPassword: 'secreto123', newPassword: 'secreto123' },
      ...auth(user.cookie),
    });
    expect(same.statusCode).toBe(400);
    expect((same.json() as ApiErrorBody).error.code).toBe('SAME_PASSWORD');

    const short = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      payload: { currentPassword: 'secreto123', newPassword: 'corta' },
      ...auth(user.cookie),
    });
    expect(short.statusCode).toBe(400);
    expect((short.json() as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');

    const anonymous = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      payload: { currentPassword: 'secreto123', newPassword: 'nuevaClave123' },
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('cambia la contraseña, revoca todas las sesiones y emite una nueva', async () => {
    const user = await registerUser(ctx.app, { email: 'ana@example.com' });
    // Segunda sesión activa (otro dispositivo).
    const otherLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ana@example.com', password: 'secreto123' },
    });
    const otherCookie = readCookie(otherLogin)!;

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/change-password',
      payload: { currentPassword: 'secreto123', newPassword: 'nuevaClave456' },
      ...auth(otherCookie),
    });
    expect(res.statusCode).toBe(200);
    const freshCookie = readCookie(res);
    expect(freshCookie).toBeDefined();
    expect(freshCookie).not.toBe(otherCookie);

    // Todas las sesiones anteriores quedan revocadas; solo vale la nueva.
    expect(await ctx.prisma.session.count({ where: { userId: user.userId } })).toBe(1);
    for (const oldCookie of [user.cookie, otherCookie]) {
      const me = await ctx.app.inject({
        method: 'GET',
        url: '/api/v1/auth/me',
        ...auth(oldCookie),
      });
      expect(me.statusCode).toBe(401);
    }
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      ...auth(freshCookie!),
    });
    expect(me.statusCode).toBe(200);

    // La contraseña vieja ya no sirve; la nueva sí.
    const oldLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ana@example.com', password: 'secreto123' },
    });
    expect(oldLogin.statusCode).toBe(401);
    const newLogin = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'ana@example.com', password: 'nuevaClave456' },
    });
    expect(newLogin.statusCode).toBe(200);
  });
});

describe('protección CSRF y rate limit', () => {
  it('rechaza mutaciones con un Origin no permitido, pero acepta el permitido y las lecturas', async () => {
    const blocked = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'https://malicioso.example' },
      payload: { email: 'ana@example.com', password: 'secreto123' },
    });
    expect(blocked.statusCode).toBe(403);
    expect((blocked.json() as ApiErrorBody).error.code).toBe('CSRF_ORIGIN');

    const user = await registerUser(ctx.app, { email: 'ana@example.com' });
    const allowed = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      headers: { origin: 'http://localhost:5173' },
      payload: { email: 'ana@example.com', password: 'secreto123' },
    });
    expect(allowed.statusCode).toBe(200);

    // Una lectura con Origin ajeno no se bloquea (CORS simplemente no expone la respuesta).
    const read = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { origin: 'https://malicioso.example' },
      ...auth(user.cookie),
    });
    expect(read.statusCode).toBe(200);
  });

  it('limita los intentos de login (429 RATE_LIMITED) cuando el rate limit está activo', async () => {
    const limited = await createTestApp({ rateLimitEnabled: true });
    try {
      let lastStatus = 0;
      let lastBody: ApiErrorBody | null = null;
      for (let attempt = 0; attempt < 21; attempt += 1) {
        const res = await limited.app.inject({
          method: 'POST',
          url: '/api/v1/auth/login',
          payload: { email: 'nadie@example.com', password: 'x' },
        });
        lastStatus = res.statusCode;
        lastBody = res.json() as ApiErrorBody;
      }
      expect(lastStatus).toBe(429);
      expect(lastBody!.error.code).toBe('RATE_LIMITED');
    } finally {
      await closeTestApp(limited);
    }
  });
});

describe('rutas inexistentes', () => {
  it('devuelve 404 con el formato de error estándar', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/v1/no-existe' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: { code: 'NOT_FOUND', message: 'Ruta no encontrada' } });

    const health = await ctx.app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ status: 'ok' });
  });
});
