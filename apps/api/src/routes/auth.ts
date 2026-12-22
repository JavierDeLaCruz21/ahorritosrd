import { Prisma } from '@prisma/client';
import {
  DEFAULT_CATEGORIES,
  changePasswordSchema,
  loginSchema,
  registerSchema,
  type SessionResponse,
} from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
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
import { parseWith } from '../lib/http';
import { toProfileDTO, toUserDTO } from '../lib/mappers';
import { buildSessionResponse } from '../lib/session';

const AUTH_RATE_LIMIT = { rateLimit: { max: 20, timeWindow: '1 minute' } } as const;

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const { prisma, config } = app;

  // POST /api/v1/auth/register
  app.post('/auth/register', { config: AUTH_RATE_LIMIT }, async (request, reply) => {
    const input = parseWith(registerSchema, request.body);
    const email = input.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) throw conflict('Ya existe una cuenta con ese correo', 'EMAIL_TAKEN');

    const passwordHash = await hashPassword(input.password);

    let user: { id: string; name: string; email: string; createdAt: Date };
    try {
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: { name: input.name, email, passwordHash },
          select: { id: true, name: true, email: true, createdAt: true },
        });
        await tx.profile.create({ data: { userId: created.id } });
        await tx.category.createMany({
          data: DEFAULT_CATEGORIES.map((category, index) => ({
            userId: created.id,
            name: category.name,
            type: category.type,
            bucket: category.bucket,
            icon: category.icon,
            isSystem: true,
            sortOrder: index,
          })),
        });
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

    // Rotación de sesión: cualquier sesión previa de esta cookie se revoca.
    const previousToken = request.cookies[config.cookieName];
    if (previousToken) {
      await prisma.session.deleteMany({ where: { tokenHash: hashToken(previousToken) } });
    }

    const session = await createSession(prisma, user.id, request.headers['user-agent'], config);
    setSessionCookie(reply, config, session.token);

    return reply.send(await buildSessionResponse(prisma, user.id));
  });

  // POST /api/v1/auth/logout
  app.post('/auth/logout', async (request, reply) => {
    const token = request.cookies[config.cookieName];
    if (token) {
      await prisma.session.deleteMany({ where: { tokenHash: hashToken(token) } });
    }
    clearSessionCookie(reply, config);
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
