import { BUCKETS, BUCKET_META, type Bucket } from './defaults';
import {
  diffDays,
  isValidISODate,
  isValidMonthKey,
  monthKeyOf,
  monthRange,
  type ISODate,
} from './dates';
import { formatDop, percentage } from './money';
import { allocateIncome, formatBpsPercent, type Rule } from './rule';
import {
  segmentIndexForDate,
  segmentsForMonth,
  type CycleSegment,
  type PayFrequency,
} from './schedule';

export type IncomeType = 'FIXED' | 'VARIABLE';

export interface BudgetProfileInput {
  monthlyNetIncomeCents: number;
  incomeType: IncomeType;
  frequency: PayFrequency;
  /** Primer día de pago (1-28) cuando la frecuencia es SEMIMONTHLY. */
  firstPayDay: number;
  rule: Rule;
}

export interface BudgetTransactionInput {
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  date: ISODate;
  /** Bolsillo instantáneo del gasto (null para ingresos). */
  bucket: Bucket | null;
  /** Si el gasto paga un gasto fijo, su id. */
  fixedExpenseId?: string | null;
}

export interface FixedExpenseInput {
  id: string;
  name: string;
  amountCents: number;
  bucket: Bucket;
  /** Día de vencimiento (1-31); se limita al último día del mes. */
  dueDay: number;
  active: boolean;
}

export interface SavingsContributionInput {
  amountCents: number;
  date: ISODate;
}

export interface BudgetInput {
  /** Mes calendario YYYY-MM que se evalúa. */
  month: string;
  /** Fecha de hoy (YYYY-MM-DD) en America/Santo_Domingo. */
  today: ISODate;
  profile: BudgetProfileInput;
  /** Movimientos del mes (la función ignora los que caigan fuera del mes). */
  transactions: BudgetTransactionInput[];
  fixedExpenses: FixedExpenseInput[];
  /** Aportes a metas de ahorro del mes. Cuentan como uso del sobre de Ahorro. */
  savingsContributions: SavingsContributionInput[];
}

export type BucketStatusLevel = 'ON_TRACK' | 'WATCH' | 'OVER';
export type HealthLevel = 'GOOD' | 'AT_RISK' | 'CRITICAL';
export type AlertSeverity = 'info' | 'success' | 'warning' | 'danger';

export interface CycleInfo {
  start: ISODate;
  end: ISODate;
  /** 0-based dentro del mes. */
  index: number;
  /** 2 si es quincenal; 1 si es mensual o si el mes no es el actual. */
  count: number;
  /** Días que quedan del ciclo incluyendo hoy (0 si el mes no es el actual). */
  daysLeft: number;
}

export interface BucketStatus {
  bucket: Bucket;
  shareBps: number;
  /** Meta mensual del sobre. */
  allocatedCents: number;
  /** Gastado en el mes (en Ahorro incluye aportes a metas). */
  spentCents: number;
  /** Gastos fijos del mes aún no pagados (reservados dentro del sobre). */
  committedCents: number;
  /** allocated - spent - committed (negativo = excedido). */
  availableCents: number;
  /** (spent + committed) / allocated * 100. */
  pctUsed: number;
  /** Gasto proyectado al cierre del mes. */
  projectedCents: number;
  projectedPct: number;
  /**
   * Cuánto puedes gastar por día del resto del mes (incluyendo hoy) sin pasarte del sobre.
   * Se calcula sobre el disponible mensual: `max(0, available) / (días restantes + 1)`.
   * Es 0 si el mes no es el actual y null en Ahorro.
   */
  safeDailyCents: number | null;
  /**
   * NEEDS/WANTS: OVER si lo usado supera la meta; WATCH si es el mes en curso y ya usaste >= 80 %
   * o tu proyección supera la meta; ON_TRACK en el resto (en meses cerrados, dentro de la meta = bien).
   * SAVINGS: ON_TRACK si la meta va cubierta o al día; WATCH si vas por detrás. Nunca OVER.
   */
  status: BucketStatusLevel;
}

export interface BudgetAlert {
  code: string;
  severity: AlertSeverity;
  bucket: Bucket | null;
  message: string;
}

export interface BudgetSuggestion {
  code: string;
  bucket: Bucket | null;
  message: string;
}

export interface BudgetStatusResult {
  month: string;
  today: ISODate;
  isCurrentMonth: boolean;
  isPastMonth: boolean;
  daysInMonth: number;
  /** Días del mes transcurridos incluyendo hoy (o el mes completo si es pasado). */
  daysElapsed: number;
  /** Días que quedan del mes después de hoy. */
  daysRemaining: number;
  /** Quincena (o mes) en curso. */
  cycle: CycleInfo;
  income: {
    /** Ingreso neto mensual configurado en el perfil. */
    expectedCents: number;
    /** Ingresos registrados en el mes. */
    receivedCents: number;
    /** Base sobre la que se calculan los sobres. */
    basisCents: number;
  };
  rule: Rule;
  buckets: Record<Bucket, BucketStatus>;
  totals: {
    allocatedCents: number;
    spentCents: number;
    committedCents: number;
    availableCents: number;
    savedCents: number;
    /** Ahorro del mes / ingreso base * 100. */
    savingsRatePct: number;
  };
  health: HealthLevel;
  alerts: BudgetAlert[];
  suggestions: BudgetSuggestion[];
}

const PCT_FORMAT = new Intl.NumberFormat('es-DO', { maximumFractionDigits: 2 });

function formatPctNumber(value: number): string {
  return `${PCT_FORMAT.format(value)} %`;
}

function sumAmounts(items: { amountCents: number }[]): number {
  return items.reduce((total, item) => total + item.amountCents, 0);
}

function savingsStatus(params: {
  allocatedCents: number;
  usedCents: number;
  incomeReceivedCents: number;
  basisCents: number;
  isPastMonth: boolean;
}): BucketStatusLevel {
  const { allocatedCents, usedCents, incomeReceivedCents, basisCents, isPastMonth } = params;
  if (allocatedCents <= 0) return 'ON_TRACK';
  if (usedCents >= allocatedCents) return 'ON_TRACK';
  if (isPastMonth) return 'WATCH';
  // Sin ingresos recibidos aún no hay nada que apartar: no es un retraso.
  if (incomeReceivedCents <= 0 || basisCents <= 0) return 'ON_TRACK';
  // El ritmo de ahorro esperado va de la mano con el ingreso efectivamente recibido.
  const expectedCents = allocatedCents * Math.min(1, incomeReceivedCents / basisCents);
  return usedCents >= expectedCents * 0.8 ? 'ON_TRACK' : 'WATCH';
}

/**
 * Motor de la regla 50/30/20: función pura que, a partir del perfil, los movimientos
 * del mes, los gastos fijos y los aportes a metas, calcula el estado de los tres sobres.
 */
export function computeBudgetStatus(input: BudgetInput): BudgetStatusResult {
  const { month, today, profile } = input;
  if (!isValidMonthKey(month)) throw new Error(`Mes inválido: ${month}`);
  if (!isValidISODate(today)) throw new Error(`Fecha inválida: ${today}`);

  const { start, end, daysInMonth: dim } = monthRange(month);
  const todayMonth = monthKeyOf(today);
  const isCurrentMonth = todayMonth === month;
  const isPastMonth = month < todayMonth;
  // Para meses pasados evaluamos "al cierre"; para meses futuros, "al inicio".
  const effectiveToday = isCurrentMonth ? today : isPastMonth ? end : start;
  const daysElapsed = diffDays(start, effectiveToday) + 1;
  const daysRemaining = dim - daysElapsed;
  const daysLeftInMonth = isCurrentMonth ? daysRemaining + 1 : 0;

  const inMonth = (date: ISODate): boolean => date >= start && date <= end;

  const incomeReceivedCents = sumAmounts(
    input.transactions.filter((tx) => tx.type === 'INCOME' && inMonth(tx.date)),
  );
  const expenses = input.transactions.filter((tx) => tx.type === 'EXPENSE' && inMonth(tx.date));
  const contributions = input.savingsContributions.filter((c) => inMonth(c.date));

  // En meses cerrados la base es lo realmente recibido (si hubo ingresos); en el mes
  // en curso, el mayor entre lo presupuestado y lo ya recibido.
  const basisCents =
    isPastMonth && incomeReceivedCents > 0
      ? incomeReceivedCents
      : Math.max(profile.monthlyNetIncomeCents, incomeReceivedCents);

  const rule = profile.rule;
  const allocation = allocateIncome(basisCents, rule);
  const allocatedByBucket: Record<Bucket, number> = {
    NEEDS: allocation.needsCents,
    WANTS: allocation.wantsCents,
    SAVINGS: allocation.savingsCents,
  };

  // Gastos fijos del mes: si no tienen un gasto vinculado este mes, se reservan.
  const paidFixedIds = new Set(
    expenses
      .map((tx) => tx.fixedExpenseId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const pendingFixed: { bucket: Bucket; amountCents: number }[] = [];
  for (const fixed of input.fixedExpenses) {
    if (!fixed.active || paidFixedIds.has(fixed.id)) continue;
    pendingFixed.push({ bucket: fixed.bucket, amountCents: fixed.amountCents });
  }

  // Ciclo de cobro en curso (quincena o mes). En meses que no son el actual el ciclo
  // informativo es el mes completo.
  let cycle: CycleInfo;
  if (isCurrentMonth) {
    const segments: CycleSegment[] = segmentsForMonth(month, {
      frequency: profile.frequency,
      firstPayDay: profile.firstPayDay,
    });
    const found = segmentIndexForDate(effectiveToday, segments);
    const index = found >= 0 ? found : segments.length - 1;
    const segment = segments[index] ?? segments[0]!;
    cycle = {
      start: segment.start,
      end: segment.end,
      index: segments.length > 1 ? index : 0,
      count: segments.length,
      daysLeft: Math.max(0, diffDays(effectiveToday, segment.end) + 1),
    };
  } else {
    cycle = { start, end, index: 0, count: 1, daysLeft: 0 };
  }

  const buckets = {} as Record<Bucket, BucketStatus>;

  for (const bucket of BUCKETS) {
    const shareBps =
      bucket === 'NEEDS' ? rule.needsBps : bucket === 'WANTS' ? rule.wantsBps : rule.savingsBps;
    const allocatedCents = allocatedByBucket[bucket];

    const bucketExpenses = expenses.filter((tx) => tx.bucket === bucket);
    const expensesCents = sumAmounts(bucketExpenses);
    const bucketContributions =
      bucket === 'SAVINGS' ? sumAmounts(contributions.filter((c) => inMonth(c.date))) : 0;
    const spentCents = expensesCents + bucketContributions;
    const committedCents = sumAmounts(pendingFixed.filter((p) => p.bucket === bucket));

    const usedCents = spentCents + committedCents;
    const availableCents = allocatedCents - usedCents;
    const pctUsed = percentage(usedCents, allocatedCents);

    // Proyección: los gastos fijos se cuentan completos; solo lo variable se extrapola.
    const linkedPaidCents = sumAmounts(bucketExpenses.filter((tx) => Boolean(tx.fixedExpenseId)));
    const variableSpentCents = Math.max(0, expensesCents - linkedPaidCents);
    const projectedVariableCents =
      bucket !== 'SAVINGS' && daysRemaining > 0 && daysElapsed > 0
        ? Math.round((variableSpentCents / daysElapsed) * daysRemaining)
        : 0;
    const projectedCents = spentCents + committedCents + projectedVariableCents;
    const projectedPct = percentage(projectedCents, allocatedCents);

    let status: BucketStatusLevel;
    if (bucket === 'SAVINGS') {
      status = savingsStatus({
        allocatedCents,
        usedCents,
        incomeReceivedCents,
        basisCents,
        isPastMonth,
      });
    } else if (usedCents > allocatedCents) {
      status = 'OVER';
    } else if (
      isCurrentMonth &&
      (pctUsed >= 80 || (allocatedCents > 0 && projectedCents > allocatedCents))
    ) {
      // Solo en el mes en curso tiene sentido avisar por ritmo: en un mes cerrado,
      // terminar dentro del sobre (aunque sea al 95 %) es haber cumplido.
      status = 'WATCH';
    } else {
      status = 'ON_TRACK';
    }

    const safeDailyCents =
      bucket === 'SAVINGS'
        ? null
        : isCurrentMonth && daysLeftInMonth > 0
          ? Math.max(0, Math.floor(Math.max(0, availableCents) / daysLeftInMonth))
          : 0;

    buckets[bucket] = {
      bucket,
      shareBps,
      allocatedCents,
      spentCents,
      committedCents,
      availableCents,
      pctUsed,
      projectedCents,
      projectedPct,
      safeDailyCents,
      status,
    };
  }

  const totals = {
    allocatedCents: BUCKETS.reduce((sum, bucket) => sum + buckets[bucket].allocatedCents, 0),
    spentCents: BUCKETS.reduce((sum, bucket) => sum + buckets[bucket].spentCents, 0),
    committedCents: BUCKETS.reduce((sum, bucket) => sum + buckets[bucket].committedCents, 0),
    availableCents: 0,
    savedCents: buckets.SAVINGS.spentCents,
    savingsRatePct: percentage(buckets.SAVINGS.spentCents, basisCents),
  };
  totals.availableCents = totals.allocatedCents - totals.spentCents - totals.committedCents;

  // ── Alertas ─────────────────────────────────────────────────────────
  const alerts: BudgetAlert[] = [];
  const savings = buckets.SAVINGS;

  if (totals.availableCents < 0) {
    alerts.push({
      code: 'OVERSPENT',
      severity: 'danger',
      bucket: null,
      message: `Tus gastos del mes superan tu ingreso base en ${formatDop(-totals.availableCents)}.`,
    });
  }

  for (const bucket of ['NEEDS', 'WANTS'] as const) {
    const status = buckets[bucket];
    const label = BUCKET_META[bucket].label;
    const usedCents = status.spentCents + status.committedCents;

    if (status.status === 'OVER') {
      alerts.push({
        code: `${bucket}_OVER`,
        severity: 'danger',
        bucket,
        message: `${label}: te pasaste ${formatDop(usedCents - status.allocatedCents)} de tu meta (llevas ${formatDop(usedCents)} de ${formatDop(status.allocatedCents)}).`,
      });
    } else if (status.status === 'WATCH') {
      alerts.push({
        code: `${bucket}_WATCH`,
        severity: 'warning',
        bucket,
        message: `${label}: llevas el ${formatPctNumber(status.pctUsed)} de tu sobre. Te quedan ${formatDop(Math.max(0, status.availableCents))} para el resto del mes (${formatDop(status.safeDailyCents ?? 0)} al día).`,
      });
    }
  }

  if (savings.allocatedCents > 0) {
    const savedCents = savings.spentCents + savings.committedCents;
    if (savedCents >= savings.allocatedCents) {
      alerts.push({
        code: 'SAVINGS_MET',
        severity: 'success',
        bucket: 'SAVINGS',
        message: `¡Cumpliste tu meta de ahorro! Apartaste ${formatDop(savedCents)} (${formatPctNumber(percentage(savedCents, basisCents))} de tu ingreso).`,
      });
    } else if (savings.status === 'WATCH') {
      alerts.push({
        code: 'SAVINGS_BEHIND',
        severity: 'warning',
        bucket: 'SAVINGS',
        message: `Vas por detrás de tu meta de ahorro: llevas ${formatDop(savedCents)} de ${formatDop(savings.allocatedCents)}. Te faltan ${formatDop(savings.allocatedCents - savedCents)} para completar tu ${formatBpsPercent(rule.savingsBps)}.`,
      });
    } else if (isCurrentMonth && incomeReceivedCents > 0) {
      // Solo recordamos apartar el ahorro cuando ya entró dinero este mes.
      alerts.push({
        code: 'SAVINGS_PENDING',
        severity: 'info',
        bucket: 'SAVINGS',
        message: `Aún tienes ${formatDop(savings.allocatedCents - savedCents)} sin apartar de tu ${formatBpsPercent(rule.savingsBps)} de ahorro.`,
      });
    }
  }

  // ── Sugerencias de rebalanceo ───────────────────────────────────────
  const suggestions: BudgetSuggestion[] = [];
  for (const bucket of ['NEEDS', 'WANTS'] as const) {
    const status = buckets[bucket];
    if (status.status !== 'OVER') continue;
    const label = BUCKET_META[bucket].label;
    const excess = status.spentCents + status.committedCents - status.allocatedCents;
    suggestions.push({
      code: `${bucket}_COVER`,
      bucket,
      message: `Para cubrir el exceso de ${label} (${formatDop(excess)}), recorta ese monto en tus próximos gastos de ${label.toLowerCase()} o cúbrelo desde otro sobre.`,
    });
    if (rule.savingsBps > 0 && basisCents > 0) {
      const newSavingsCents = savings.allocatedCents - excess;
      if (newSavingsCents >= 0) {
        const newRateBps = Math.round((newSavingsCents / basisCents) * 10_000);
        suggestions.push({
          code: `${bucket}_FROM_SAVINGS`,
          bucket,
          message: `Si cubres el exceso de ${label} con tu ahorro, tu tasa de ahorro bajaría a ${formatBpsPercent(newRateBps)}.`,
        });
      }
    }
  }
  if (
    savings.status === 'WATCH' &&
    savings.spentCents + savings.committedCents < savings.allocatedCents
  ) {
    const missingCents = savings.allocatedCents - savings.spentCents - savings.committedCents;
    suggestions.push({
      code: 'SAVINGS_TOPUP',
      bucket: 'SAVINGS',
      message: `Aparta ${formatDop(missingCents)} de tu próximo ingreso para completar tu ${formatBpsPercent(rule.savingsBps)} de ahorro.`,
    });
  }

  // ── Salud financiera global ─────────────────────────────────────────
  const anyExpenseBucketRisk = (['NEEDS', 'WANTS'] as const).some(
    (bucket) => buckets[bucket].status === 'OVER' || buckets[bucket].status === 'WATCH',
  );
  let health: HealthLevel;
  if (totals.availableCents < 0) health = 'CRITICAL';
  else if (anyExpenseBucketRisk || savings.status === 'WATCH') health = 'AT_RISK';
  else health = 'GOOD';

  return {
    month,
    today,
    isCurrentMonth,
    isPastMonth,
    daysInMonth: dim,
    daysElapsed,
    daysRemaining,
    cycle,
    income: {
      expectedCents: profile.monthlyNetIncomeCents,
      receivedCents: incomeReceivedCents,
      basisCents,
    },
    rule,
    buckets,
    totals,
    health,
    alerts,
    suggestions,
  };
}
