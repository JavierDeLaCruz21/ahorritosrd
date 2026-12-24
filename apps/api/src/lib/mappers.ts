import type {
  Category,
  FixedExpense,
  Goal,
  GoalContribution,
  Profile,
  Transaction,
  User,
} from '@prisma/client';
import {
  goalProgress,
  suggestedMonthlyContribution,
  utcDateToISODate,
  type CategoryDTO,
  type CategoryRef,
  type FixedExpenseDTO,
  type GoalContributionDTO,
  type GoalDTO,
  type ISODate,
  type ProfileDTO,
  type TransactionDTO,
  type UserDTO,
} from '@ahorritosrd/shared';

export function toUserDTO(
  user: Pick<User, 'id' | 'name' | 'email' | 'createdAt' | 'passwordHash' | 'googleId'>,
): UserDTO {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    hasPassword: user.passwordHash !== null,
    googleLinked: user.googleId !== null,
  };
}

export function toProfileDTO(profile: Profile): ProfileDTO {
  return {
    monthlyNetIncomeCents: profile.monthlyNetIncomeCents,
    incomeType: profile.incomeType,
    frequency: profile.frequency,
    firstPayDay: profile.firstPayDay,
    rule: {
      needsBps: profile.needsBps,
      wantsBps: profile.wantsBps,
      savingsBps: profile.savingsBps,
    },
    ruleMode: profile.ruleMode,
    onboardingCompleted: profile.onboardingCompleted,
  };
}

export function toCategoryRef(
  category: Pick<Category, 'id' | 'name' | 'icon' | 'type' | 'bucket'>,
): CategoryRef {
  return {
    id: category.id,
    name: category.name,
    icon: category.icon,
    type: category.type,
    bucket: category.bucket,
  };
}

export function toCategoryDTO(category: Category, spentThisMonthCents?: number): CategoryDTO {
  return {
    ...toCategoryRef(category),
    isSystem: category.isSystem,
    sortOrder: category.sortOrder,
    ...(spentThisMonthCents !== undefined ? { spentThisMonthCents } : {}),
  };
}

export interface FixedExpensePaymentInfo {
  paidThisMonth: boolean;
  paidTransactionId: string | null;
  paidDate: ISODate | null;
}

export function toFixedExpenseDTO(
  fixed: FixedExpense & { category: Category },
  payment?: FixedExpensePaymentInfo,
): FixedExpenseDTO {
  return {
    id: fixed.id,
    name: fixed.name,
    amountCents: fixed.amountCents,
    dueDay: fixed.dueDay,
    active: fixed.active,
    categoryId: fixed.categoryId,
    category: toCategoryRef(fixed.category),
    ...(payment
      ? {
          paidThisMonth: payment.paidThisMonth,
          paidTransactionId: payment.paidTransactionId,
          paidDate: payment.paidDate,
        }
      : {}),
  };
}

export function toTransactionDTO(tx: Transaction & { category: Category }): TransactionDTO {
  return {
    id: tx.id,
    type: tx.type,
    amountCents: tx.amountCents,
    date: utcDateToISODate(tx.date),
    note: tx.note,
    fixedExpenseId: tx.fixedExpenseId,
    categoryId: tx.categoryId,
    category: toCategoryRef(tx.category),
    bucket: tx.bucket,
    createdAt: tx.createdAt.toISOString(),
  };
}

export function toContributionDTO(contribution: GoalContribution): GoalContributionDTO {
  return {
    id: contribution.id,
    goalId: contribution.goalId,
    amountCents: contribution.amountCents,
    date: utcDateToISODate(contribution.date),
    note: contribution.note,
    isInitial: contribution.isInitial,
    createdAt: contribution.createdAt.toISOString(),
  };
}

export type GoalWithContributions = Goal & { contributions: GoalContribution[] };

/**
 * Construye el DTO de una meta: ahorrado, faltante, porcentaje, aporte mensual sugerido
 * y aportes del mes consultado. `month` es el mes evaluado (por defecto, el actual).
 */
export function toGoalDTO(
  goal: GoalWithContributions,
  options: { today: ISODate; month?: string },
): GoalDTO {
  const savedCents = goal.contributions.reduce((sum, c) => sum + c.amountCents, 0);
  const progress = goalProgress(goal.targetCents, savedCents);
  const deadline = goal.deadline ? utcDateToISODate(goal.deadline) : null;
  const contributedThisMonthCents = options.month
    ? goal.contributions
        .filter((c) => !c.isInitial && utcDateToISODate(c.date).slice(0, 7) === options.month)
        .reduce((sum, c) => sum + c.amountCents, 0)
    : 0;
  const contributions = [...goal.contributions]
    .sort(
      (a, b) =>
        b.date.getTime() - a.date.getTime() || b.createdAt.getTime() - a.createdAt.getTime(),
    )
    .map(toContributionDTO);

  return {
    id: goal.id,
    name: goal.name,
    icon: goal.icon,
    targetCents: goal.targetCents,
    deadline,
    status: goal.status,
    savedCents: progress.savedCents,
    remainingCents: progress.remainingCents,
    pct: progress.pct,
    suggestedMonthlyCents:
      goal.status === 'ACTIVE'
        ? suggestedMonthlyContribution(progress.remainingCents, deadline, options.today)
        : null,
    contributedThisMonthCents,
    contributions,
    createdAt: goal.createdAt.toISOString(),
  };
}
