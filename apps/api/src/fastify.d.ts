import type { FastifyReply } from 'fastify';
import type { Profile, User } from '@prisma/client';
import type { AppConfig } from './env';
import type { Db } from './prisma';

export interface AuthContext {
  sessionId: string;
  token: string;
  user: Pick<User, 'id' | 'name' | 'email' | 'createdAt' | 'passwordHash' | 'googleId'>;
  profile: Profile | null;
  expiresAt: Date;
  /** Última re-autenticación explícita en esta sesión (para acciones sensibles). */
  reauthenticatedAt: Date | null;
}

declare module 'fastify' {
  interface FastifyInstance {
    config: AppConfig;
    prisma: Db;
    requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }

  interface FastifyRequest {
    auth: AuthContext | null;
  }
}
