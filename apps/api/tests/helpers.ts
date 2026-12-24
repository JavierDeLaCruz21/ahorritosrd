import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import {
  DEFAULT_RULE,
  type CategoryDTO,
  type FixedExpenseDTO,
  type GoalDTO,
  type Rule,
  type SessionResponse,
  type TransactionDTO,
} from '@ahorritosrd/shared';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../src/app';
import type { AppConfig } from '../src/env';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:password@localhost:55433/ahorritosrd_test?schema=public';
export const SESSION_COOKIE = 'ahorritosrd_session';

export interface TestContext {
  app: FastifyInstance;
  prisma: PrismaClient;
}

export async function createTestApp(overrides: Partial<AppConfig> = {}): Promise<TestContext> {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
    log: ['error'],
  });
  await prisma.$connect();
  const app = await buildApp({
    db: prisma,
    logger: false,
    config: {
      nodeEnv: 'test',
      cookieSecure: false,
      allowedOrigins: ['http://localhost:5173'],
      sessionTtlMs: 30 * 24 * 60 * 60 * 1000,
      rateLimitEnabled: false,
      logLevel: 'silent',
      googleClientId: undefined,
      googleClientSecret: undefined,
      googleRedirectUri: undefined,
      totpEncryptionKey: Buffer.alloc(32, 7).toString('base64'),
      ...overrides,
    },
  });
  await app.ready();
  return { app, prisma };
}

export async function closeTestApp(ctx: TestContext): Promise<void> {
  await ctx.app.close();
  await ctx.prisma.$disconnect();
}

export async function resetDatabase(prisma: PrismaClient): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE "GoalContribution", "Goal", "Transaction", "FixedExpense", "Category", "Session", "TwoFactorChallenge", "RecoveryCode", "Profile", "User" RESTART IDENTITY CASCADE',
  );
}

function setCookieHeaders(res: LightMyRequestResponse): string[] {
  const header = res.headers['set-cookie'];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

/** Extrae el valor de una cookie del header Set-Cookie (o undefined si no está). */
export function readCookie(res: LightMyRequestResponse, name = SESSION_COOKIE): string | undefined {
  for (const raw of setCookieHeaders(res)) {
    const first = raw.split(';')[0] ?? '';
    if (first.startsWith(`${name}=`)) return first.slice(name.length + 1);
  }
  return undefined;
}

/** Devuelve el header Set-Cookie completo de la sesión (para inspeccionar atributos). */
export function rawSessionCookie(res: LightMyRequestResponse): string | undefined {
  return setCookieHeaders(res).find((raw) => raw.startsWith(`${SESSION_COOKIE}=`));
}

/** Opciones de inject para enviar la cookie de sesión. */
export function auth(cookie: string): { cookies: Record<string, string> } {
  return { cookies: { [SESSION_COOKIE]: cookie } };
}

let userCounter = 0;

export interface TestUser {
  cookie: string;
  userId: string;
  email: string;
  name: string;
  rawCookie: string;
  body: SessionResponse;
}

export async function registerUser(
  app: FastifyInstance,
  overrides: Partial<{ name: string; email: string; password: string }> = {},
): Promise<TestUser> {
  userCounter += 1;
  const payload = {
    name: 'Ana Pérez',
    email: `ana${userCounter}-${randomUUID().slice(0, 8)}@example.com`,
    password: 'secreto123',
    ...overrides,
  };
  const res = await app.inject({ method: 'POST', url: '/api/v1/auth/register', payload });
  if (res.statusCode !== 201) throw new Error(`register falló: ${res.statusCode} ${res.body}`);
  const cookie = readCookie(res);
  const rawCookie = rawSessionCookie(res);
  if (!cookie || !rawCookie) throw new Error('register no devolvió cookie de sesión');
  const body = res.json() as SessionResponse;
  return {
    cookie,
    rawCookie,
    userId: body.user.id,
    email: payload.email,
    name: payload.name,
    body,
  };
}

export async function getCategories(app: FastifyInstance, cookie: string): Promise<CategoryDTO[]> {
  const res = await app.inject({ method: 'GET', url: '/api/v1/categories', ...auth(cookie) });
  if (res.statusCode !== 200) throw new Error(`categories falló: ${res.statusCode} ${res.body}`);
  return res.json() as CategoryDTO[];
}

export function categoryByName(categories: CategoryDTO[], name: string): CategoryDTO {
  const found = categories.find((category) => category.name === name);
  if (!found) throw new Error(`Categoría no encontrada: ${name}`);
  return found;
}

export interface OnboardingOptions {
  incomeCents?: number;
  incomeType?: 'FIXED' | 'VARIABLE';
  frequency?: 'MONTHLY' | 'SEMIMONTHLY';
  firstPayDay?: number;
  rule?: Rule;
  ruleMode?: 'STRICT' | 'ADJUSTED';
  fixed?: { name: string; amountCents: number; categoryName: string; dueDay: number }[];
  goal?: {
    name: string;
    targetCents: number;
    deadline?: string | null;
    initialContributionCents?: number;
  };
  hasPriorSavings?: boolean;
}

export async function onboardUser(
  app: FastifyInstance,
  cookie: string,
  options: OnboardingOptions = {},
): Promise<SessionResponse> {
  const categories = await getCategories(app, cookie);
  const payload = {
    profile: {
      monthlyNetIncomeCents: options.incomeCents ?? 5_200_000,
      incomeType: options.incomeType ?? 'FIXED',
      frequency: options.frequency ?? 'SEMIMONTHLY',
      firstPayDay: options.firstPayDay ?? 15,
      rule: options.rule ?? DEFAULT_RULE,
      ruleMode: options.ruleMode ?? 'STRICT',
    },
    fixedExpenses: (options.fixed ?? []).map((fixed) => ({
      name: fixed.name,
      amountCents: fixed.amountCents,
      categoryId: categoryByName(categories, fixed.categoryName).id,
      dueDay: fixed.dueDay,
    })),
    ...(options.goal ? { goal: options.goal } : {}),
    ...(options.hasPriorSavings !== undefined ? { hasPriorSavings: options.hasPriorSavings } : {}),
  };
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/onboarding/complete',
    payload,
    ...auth(cookie),
  });
  if (res.statusCode !== 200) throw new Error(`onboarding falló: ${res.statusCode} ${res.body}`);
  return res.json() as SessionResponse;
}

/** Crea un movimiento de gasto usando una categoría por nombre. */
export async function createExpense(
  app: FastifyInstance,
  cookie: string,
  input: {
    categoryName: string;
    amountCents: number;
    date: string;
    note?: string;
    fixedExpenseId?: string;
  },
): Promise<TransactionDTO> {
  const categories = await getCategories(app, cookie);
  const category = categoryByName(categories, input.categoryName);
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/transactions',
    payload: {
      type: 'EXPENSE',
      amountCents: input.amountCents,
      date: input.date,
      categoryId: category.id,
      ...(input.note !== undefined ? { note: input.note } : {}),
      ...(input.fixedExpenseId ? { fixedExpenseId: input.fixedExpenseId } : {}),
    },
    ...auth(cookie),
  });
  if (res.statusCode !== 201) throw new Error(`gasto falló: ${res.statusCode} ${res.body}`);
  return res.json() as TransactionDTO;
}

export async function createIncome(
  app: FastifyInstance,
  cookie: string,
  input: { categoryName: string; amountCents: number; date: string; note?: string },
): Promise<TransactionDTO> {
  const categories = await getCategories(app, cookie);
  const category = categoryByName(categories, input.categoryName);
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/transactions',
    payload: {
      type: 'INCOME',
      amountCents: input.amountCents,
      date: input.date,
      categoryId: category.id,
      ...(input.note !== undefined ? { note: input.note } : {}),
    },
    ...auth(cookie),
  });
  if (res.statusCode !== 201) throw new Error(`ingreso falló: ${res.statusCode} ${res.body}`);
  return res.json() as TransactionDTO;
}

export async function createGoal(
  app: FastifyInstance,
  cookie: string,
  input: { name: string; targetCents: number; deadline?: string | null; icon?: string },
): Promise<GoalDTO> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/goals',
    payload: input,
    ...auth(cookie),
  });
  if (res.statusCode !== 201) throw new Error(`meta falló: ${res.statusCode} ${res.body}`);
  return res.json() as GoalDTO;
}

export async function contribute(
  app: FastifyInstance,
  cookie: string,
  goalId: string,
  input: { amountCents: number; date: string; note?: string },
): Promise<GoalDTO> {
  const res = await app.inject({
    method: 'POST',
    url: `/api/v1/goals/${goalId}/contributions`,
    payload: input,
    ...auth(cookie),
  });
  if (res.statusCode !== 201) throw new Error(`aporte falló: ${res.statusCode} ${res.body}`);
  return res.json() as GoalDTO;
}

export async function getFixedExpenses(
  app: FastifyInstance,
  cookie: string,
  month?: string,
): Promise<FixedExpenseDTO[]> {
  const res = await app.inject({
    method: 'GET',
    url: month ? `/api/v1/fixed-expenses?month=${month}` : '/api/v1/fixed-expenses',
    ...auth(cookie),
  });
  if (res.statusCode !== 200)
    throw new Error(`fixed-expenses falló: ${res.statusCode} ${res.body}`);
  return res.json() as FixedExpenseDTO[];
}
