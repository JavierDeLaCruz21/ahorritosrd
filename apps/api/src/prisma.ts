import { PrismaClient } from '@prisma/client';

export type Db = PrismaClient;

export function createPrismaClient(databaseUrl?: string): PrismaClient {
  return new PrismaClient({
    log: process.env.PRISMA_LOG === '1' ? ['query', 'warn', 'error'] : ['error'],
    ...(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : {}),
  });
}
