import type { Category, FixedExpense, GoalContribution, Transaction } from '@prisma/client';
import {
  BUCKETS,
  computeBudgetStatus,
  isoDateToUtcDate,
  lastMonthKeys,
  monthKeyOf,
  monthRange,
  todayInSantoDomingo,
  utcDateToISODate,
  type BudgetInput,
  type BudgetStatusResponse,
  type BudgetStatusResult,
  type Bucket,
  type CategorySpendingDTO,
  type FixedExpenseDTO,
  type GoalDTO,
  type ISODate,
  type ReportBucketSummary,
  type ReportMonthDTO,
  type ReportResponse,
} from '@ahorritosrd/shared';
import { notFound } from '../errors';
import {
  toFixedExpenseDTO,
  toGoalDTO,
  type FixedExpensePaymentInfo,
  type GoalWithContributions,
} from '../lib/mappers';
import type { Db } from '../prisma';

export type TransactionWithCategory = Transaction & { category: Category };
export type FixedExpenseWithCategory = FixedExpense & { category: Category };

export interface EngineProfile {
  monthlyNetIncomeCents: number;
  incomeType: 'FIXED' | 'VARIABLE';
  frequency: 'MONTHLY' | 'SEMIMONTHLY';
  firstPayDay: number;
  needsBps: number;
  wantsBps: number;
  savingsBps: number;
}

/** Bucket efectivo de un gasto: la instantánea del movimiento o, si falta, el de su categoría. */
export function effectiveExpenseBucket(tx: TransactionWithCategory): Bucket {
  return tx.bucket ?? tx.category.bucket ?? 'NEEDS';
}

export function buildBudgetInput(params: {
  profile: EngineProfile;
  transactions: TransactionWithCategory[];
  fixedExpenses: FixedExpenseWithCategory[];
  contributions: { amountCents: number; date: Date }[];
  month: string;
  today: ISODate;
}): BudgetInput {
  const { profile, transactions, fixedExpenses, contributions, month, today } = params;
  return {
    month,
    today,
    profile: {
      monthlyNetIncomeCents: profile.monthlyNetIncomeCents,
      incomeType: profile.incomeType,
      frequency: profile.frequency,
      firstPayDay: profile.firstPayDay,
      rule: {
        needsBps: profile.needsBps,
        wantsBps: profile.wantsBps,
        savingsBps: profile.savingsBps,
      },
    },
    transactions: transactions.map((tx) => ({
      type: tx.type,
      amountCents: tx.amountCents,
      date: utcDateToISODate(tx.date),
      bucket: tx.type === 'EXPENSE' ? effectiveExpenseBucket(tx) : null,
      fixedExpenseId: tx.fixedExpenseId,
    })),
    fixedExpenses: fixedExpenses.map((fixed) => ({
      id: fixed.id,
      name: fixed.name,
      amountCents: fixed.amountCents,
      bucket: fixed.category.bucket ?? 'NEEDS',
      dueDay: fixed.dueDay,
      active: fixed.active,
    })),
    savingsContributions: contributions.map((c) => ({
      amountCents: c.amountCents,
      date: utcDateToISODate(c.date),
    })),
  };
}

/** Pagos de gastos fijos registrados en un mes (a lo sumo uno por fijo gracias a la regla de negocio). */
export function fixedPaymentsForMonth(
  transactions: TransactionWithCategory[],
  month: string,
): Map<string, FixedExpensePaymentInfo> {
  const payments = new Map<string, FixedExpensePaymentInfo>();
  const ordered = [...transactions].sort(
    (a, b) => a.date.getTime() - b.date.getTime() || a.createdAt.getTime() - b.createdAt.getTime(),
  );
  for (const tx of ordered) {
    if (tx.type !== 'EXPENSE' || !tx.fixedExpenseId) continue;
    const date = utcDateToISODate(tx.date);
    if (date.slice(0, 7) !== month) continue;
    if (payments.has(tx.fixedExpenseId)) continue;
    payments.set(tx.fixedExpenseId, {
      paidThisMonth: true,
      paidTransactionId: tx.id,
      paidDate: date,
    });
  }
  return payments;
}

export function paymentInfoFor(
  fixedId: string,
  payments: Map<string, FixedExpensePaymentInfo>,
): FixedExpensePaymentInfo {
  return payments.get(fixedId) ?? { paidThisMonth: false, paidTransactionId: null, paidDate: null };
}

/** Gasto del mes por categoría (y bucket instantáneo), de mayor a menor. */
export function categorySpendingForMonth(
  transactions: TransactionWithCategory[],
  month: string,
): CategorySpendingDTO[] {
  const groups = new Map<
    string,
    {
      categoryId: string;
      name: string;
      icon: string;
      bucket: Bucket;
      spentCents: number;
      count: number;
    }
  >();
  for (const tx of transactions) {
    if (tx.type !== 'EXPENSE') continue;
    if (utcDateToISODate(tx.date).slice(0, 7) !== month) continue;
    const bucket = effectiveExpenseBucket(tx);
    const key = `${tx.categoryId}:${bucket}`;
    const current = groups.get(key);
    if (current) {
      current.spentCents += tx.amountCents;
      current.count += 1;
    } else {
      groups.set(key, {
        categoryId: tx.categoryId,
        name: tx.category.name,
        icon: tx.category.icon,
        bucket,
        spentCents: tx.amountCents,
        count: 1,
      });
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.spentCents - a.spentCents || a.name.localeCompare(b.name, 'es'),
  );
}

const GOAL_INCLUDE = {
  contributions: { orderBy: [{ date: 'desc' as const }, { createdAt: 'desc' as const }] },
};

export async function findProfileOrThrow(db: Db, userId: string): Promise<EngineProfile> {
  const profile = await db.profile.findUnique({ where: { userId } });
  if (!profile) throw notFound('Perfil no encontrado', 'PROFILE_NOT_FOUND');
  return profile;
}

/**
 * Carga todo lo necesario para evaluar un mes con el motor 50/30/20 y arma la
 * respuesta completa de `GET /budget/status`: estado, metas, gasto por categoría y fijos.
 */
export async function loadBudgetStatus(
  db: Db,
  userId: string,
  monthInput?: string,
  todayInput?: ISODate,
): Promise<BudgetStatusResponse> {
  const today = todayInput ?? todayInSantoDomingo();
  const month = monthInput ?? monthKeyOf(today);
  const profile = await findProfileOrThrow(db, userId);
  const { start, end } = monthRange(month);
  const startDate = isoDateToUtcDate(start);
  const endDate = isoDateToUtcDate(end);

  const [transactions, fixedExpenses, contributions, goals] = await Promise.all([
    db.transaction.findMany({
      where: { userId, date: { gte: startDate, lte: endDate } },
      include: { category: true },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    }),
    db.fixedExpense.findMany({
      where: { userId },
      include: { category: true },
      orderBy: [{ active: 'desc' }, { dueDay: 'asc' }, { name: 'asc' }],
    }),
    db.goalContribution.findMany({
      where: { goal: { userId }, isInitial: false, date: { gte: startDate, lte: endDate } },
      orderBy: { date: 'asc' },
    }),
    db.goal.findMany({
      where: { userId, status: { not: 'ARCHIVED' } },
      include: GOAL_INCLUDE,
      orderBy: [{ createdAt: 'asc' }],
    }),
  ]);

  const status = computeBudgetStatus(
    buildBudgetInput({ profile, transactions, fixedExpenses, contributions, month, today }),
  );
  const payments = fixedPaymentsForMonth(transactions, month);

  const goalDTOs: GoalDTO[] = goals.map((goal) => toGoalDTO(goal, { today, month }));
  const fixedDTOs: FixedExpenseDTO[] = fixedExpenses.map((fixed) =>
    toFixedExpenseDTO(fixed, paymentInfoFor(fixed.id, payments)),
  );

  return {
    status,
    goals: goalDTOs,
    byCategory: categorySpendingForMonth(transactions, month),
    fixedExpenses: fixedDTOs,
  };
}

function toReportMonth(status: BudgetStatusResult): ReportMonthDTO {
  const buckets = {} as Record<Bucket, ReportBucketSummary>;
  for (const bucket of BUCKETS) {
    const info = status.buckets[bucket];
    buckets[bucket] = {
      allocatedCents: info.allocatedCents,
      spentCents: info.spentCents,
      committedCents: info.committedCents,
      pctUsed: info.pctUsed,
      status: info.status,
    };
  }
  return {
    month: status.month,
    incomeReceivedCents: status.income.receivedCents,
    basisCents: status.income.basisCents,
    buckets,
    savedCents: status.totals.savedCents,
    savingsRatePct: status.totals.savingsRatePct,
    health: status.health,
  };
}

/**
 * Historial de los últimos `months` meses (terminando en `endMonth`) evaluado con el
 * motor 50/30/20. Se evalúa con la regla y el perfil actuales.
 */
export async function loadMonthlyReport(
  db: Db,
  userId: string,
  options: { months: number; endMonth?: string; today?: ISODate },
): Promise<ReportResponse> {
  const today = options.today ?? todayInSantoDomingo();
  const endMonth = options.endMonth ?? monthKeyOf(today);
  const monthKeys = lastMonthKeys(endMonth, options.months);
  const firstMonth = monthKeys[0]!;
  const firstStart = isoDateToUtcDate(monthRange(firstMonth).start);
  const lastEnd = isoDateToUtcDate(monthRange(endMonth).end);

  const profile = await findProfileOrThrow(db, userId);
  const [transactions, fixedExpenses, contributions] = await Promise.all([
    db.transaction.findMany({
      where: { userId, date: { gte: firstStart, lte: lastEnd } },
      include: { category: true },
    }),
    db.fixedExpense.findMany({ where: { userId }, include: { category: true } }),
    db.goalContribution.findMany({
      where: { goal: { userId }, isInitial: false, date: { gte: firstStart, lte: lastEnd } },
    }),
  ]);

  const months = monthKeys.map((month) => {
    const status = computeBudgetStatus(
      buildBudgetInput({ profile, transactions, fixedExpenses, contributions, month, today }),
    );
    return toReportMonth(status);
  });

  return { months };
}

export type { GoalContribution, GoalWithContributions };
