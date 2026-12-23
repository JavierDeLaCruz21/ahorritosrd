import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { Prisma } from '@prisma/client';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { assertConfig, loadConfig, type AppConfig } from './env';
import { AppError, forbidden, fromZodError, unauthorized } from './errors';
import { clearSessionCookie, hashToken, setSessionCookie } from './lib/auth';
import { createPrismaClient, type Db } from './prisma';
import { authRoutes } from './routes/auth';
import { budgetRoutes } from './routes/budget';
import { categoriesRoutes } from './routes/categories';
import { fixedExpensesRoutes } from './routes/fixed-expenses';
import { goalsRoutes } from './routes/goals';
import { profileRoutes } from './routes/profile';
import { reportsRoutes } from './routes/reports';
import { transactionsRoutes } from './routes/transactions';
import { twoFactorRoutes } from './routes/two-factor';

export interface BuildAppOptions {
  config?: Partial<AppConfig>;
  /** Cliente Prisma inyectado (pruebas). Si no se pasa, se crea uno con DATABASE_URL. */
  db?: Db;
  /** `false` desactiva el logger (pruebas). */
  logger?: boolean;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
/** La sesión deslizante se renueva en la base como máximo una vez por hora. */
const SESSION_RENEW_INTERVAL_MS = 60 * 60 * 1000;
const MAX_BODY_BYTES = 100 * 1024;

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = loadConfig({
    ...options.config,
    ...(options.logger === false ? { logLevel: 'silent' } : {}),
  });
  if (!options.db) assertConfig(config);

  const prettyLogger = !config.isProduction && config.logLevel !== 'silent';
  const app = Fastify({
    logger:
      config.logLevel === 'silent'
        ? false
        : {
            level: config.logLevel,
            ...(prettyLogger
              ? {
                  transport: {
                    target: 'pino-pretty',
                    options: {
                      colorize: true,
                      translateTime: 'SYS:HH:MM:ss',
                      ignore: 'pid,hostname',
                    },
                  },
                }
              : {}),
          },
    trustProxy: config.isProduction,
    bodyLimit: MAX_BODY_BYTES,
  });

  const db = options.db ?? createPrismaClient(config.databaseUrl);
  app.decorate('config', config);
  app.decorate('prisma', db);
  app.decorateRequest('auth', null);
  app.decorate('requireAuth', async (request: FastifyRequest) => {
    if (!request.auth) throw unauthorized();
  });
  if (!options.db) {
    app.addHook('onClose', async () => {
      await db.$disconnect();
    });
  }

  // ── Plugins ───────────────────────────────────────────────────────────
  await app.register(cookie);
  await app.register(helmet, {
    // La API solo devuelve JSON; la CSP se sirve desde la web.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  const allowedOrigins = new Set(config.allowedOrigins.map(normalizeOrigin));
  const isAllowedOrigin = (origin: string | undefined): boolean =>
    !origin || allowedOrigins.has(normalizeOrigin(origin));

  await app.register(cors, {
    origin: (origin, callback) => {
      callback(null, isAllowedOrigin(origin));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Accept'],
    maxAge: 600,
  });

  if (config.rateLimitEnabled) {
    await app.register(rateLimit, {
      global: true,
      max: 300,
      timeWindow: '1 minute',
      // El plugin lanza el valor devuelto; el error handler lo convierte al formato estándar.
      errorResponseBuilder: (_request, context) => {
        const error = new Error(
          `Demasiadas solicitudes. Intenta de nuevo en ${context.after}.`,
        ) as Error & { statusCode: number; code: string };
        error.statusCode = 429;
        error.code = 'RATE_LIMITED';
        return error;
      },
    });
  }

  // ── Seguridad: verificación de Origin en mutaciones (CSRF) ─────────────
  app.addHook('onRequest', async (request) => {
    if (!MUTATING_METHODS.has(request.method)) return;
    const origin = request.headers.origin;
    // Los clientes que no son navegador (curl, health checks) no envían Origin.
    if (origin !== undefined && !isAllowedOrigin(origin)) {
      throw forbidden('Origen no permitido', 'CSRF_ORIGIN');
    }
  });

  // ── Sesión: carga la sesión desde la cookie httpOnly y la renueva (sliding) ──
  app.addHook('onRequest', async (request, reply) => {
    const token = request.cookies[config.cookieName];
    if (!token) return;

    const session = await db.session.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { include: { profile: true } } },
    });
    if (!session) {
      clearSessionCookie(reply, config);
      return;
    }

    const now = Date.now();
    if (session.expiresAt.getTime() <= now) {
      await db.session.delete({ where: { id: session.id } }).catch(() => undefined);
      clearSessionCookie(reply, config);
      return;
    }

    const { profile, ...user } = session.user;
    request.auth = {
      sessionId: session.id,
      token,
      user,
      profile,
      expiresAt: session.expiresAt,
      reauthenticatedAt: session.reauthenticatedAt,
    };

    if (now - session.lastUsedAt.getTime() > SESSION_RENEW_INTERVAL_MS) {
      const expiresAt = new Date(now + config.sessionTtlMs);
      await db.session
        .update({
          where: { id: session.id },
          data: { lastUsedAt: new Date(now), expiresAt },
        })
        .catch(() => undefined);
      request.auth.expiresAt = expiresAt;
      setSessionCookie(reply, config, token);
    }
  });

  // ── Manejo de errores ─────────────────────────────────────────────────
  // Debe registrarse antes que las rutas para que los plugins encapsulados lo hereden.
  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({
      error: { code: 'NOT_FOUND', message: 'Ruta no encontrada' },
    });
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      return reply
        .status(error.statusCode)
        .send({ error: { code: error.code, message: error.message } });
    }
    if (error instanceof ZodError) {
      const appError = fromZodError(error);
      return reply
        .status(appError.statusCode)
        .send({ error: { code: appError.code, message: appError.message } });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply
          .status(409)
          .send({ error: { code: 'CONFLICT', message: 'Ya existe un registro con esos datos' } });
      }
      if (error.code === 'P2025') {
        return reply
          .status(404)
          .send({ error: { code: 'NOT_FOUND', message: 'Recurso no encontrado' } });
      }
      if (error.code === 'P2003') {
        return reply.status(409).send({
          error: {
            code: 'CONFLICT',
            message: 'La operación entra en conflicto con datos relacionados',
          },
        });
      }
      request.log.error({ err: error }, 'Error de Prisma no controlado');
      return reply.status(500).send({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Ocurrió un error inesperado. Intenta de nuevo.',
        },
      });
    }

    // Errores propios de Fastify (JSON inválido, cuerpo demasiado grande, etc.).
    const fastifyError = error as { statusCode?: unknown; code?: unknown; message?: string };
    const statusCode = typeof fastifyError.statusCode === 'number' ? fastifyError.statusCode : 500;
    if (statusCode >= 400 && statusCode < 500) {
      const code = typeof fastifyError.code === 'string' ? fastifyError.code : 'BAD_REQUEST';
      let message = fastifyError.message ?? 'Solicitud inválida';
      if (code === 'FST_ERR_CTP_INVALID_JSON_BODY') {
        message = 'El cuerpo de la solicitud no es JSON válido';
      } else if (code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
        message = 'El cuerpo de la solicitud es demasiado grande';
      } else if (code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
        message = 'Tipo de contenido no soportado (usa application/json)';
      }
      return reply.status(statusCode).send({ error: { code, message } });
    }

    request.log.error({ err: error }, 'Error no controlado');
    return reply.status(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Ocurrió un error inesperado. Intenta de nuevo.' },
    });
  });

  // ── Rutas ─────────────────────────────────────────────────────────────
  app.get('/health', async () => ({ status: 'ok', service: 'ahorritosrd-api' }));

  await app.register(
    async (api) => {
      api.get('/health', async () => ({ status: 'ok', service: 'ahorritosrd-api' }));
      await api.register(authRoutes);
      await api.register(twoFactorRoutes);
      await api.register(profileRoutes);
      await api.register(categoriesRoutes);
      await api.register(fixedExpensesRoutes);
      await api.register(transactionsRoutes);
      await api.register(budgetRoutes);
      await api.register(goalsRoutes);
      await api.register(reportsRoutes);
    },
    { prefix: '/api/v1' },
  );

  return app;
}
