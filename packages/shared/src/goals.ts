import { diffDays, type ISODate } from './dates';
import { round2 } from './money';

export interface GoalProgress {
  savedCents: number;
  remainingCents: number;
  /** Porcentaje de la meta (puede superar 100 si se ahorró de más). */
  pct: number;
  completed: boolean;
}

export function goalProgress(targetCents: number, savedCents: number): GoalProgress {
  const target = Math.max(0, Math.round(targetCents));
  const saved = Math.max(0, Math.round(savedCents));
  const remainingCents = Math.max(0, target - saved);
  const pct = target > 0 ? round2((saved / target) * 100) : 100;
  return { savedCents: saved, remainingCents, pct, completed: target > 0 && saved >= target };
}

/**
 * Aporte mensual sugerido para completar una meta antes de su fecha límite.
 * Devuelve null si la meta no tiene fecha límite; 0 si ya está completa.
 * Redondea hacia arriba a pesos completos.
 */
export function suggestedMonthlyContribution(
  remainingCents: number,
  deadline: ISODate | null,
  today: ISODate,
): number | null {
  if (!deadline) return null;
  const remaining = Math.max(0, Math.round(remainingCents));
  if (remaining === 0) return 0;
  const daysLeft = Math.max(1, diffDays(today, deadline));
  const monthsLeft = Math.max(1, Math.ceil(daysLeft / 30.44));
  return Math.ceil(remaining / monthsLeft / 100) * 100;
}
