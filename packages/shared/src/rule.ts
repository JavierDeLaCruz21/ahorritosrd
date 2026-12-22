import { formatDop, percentage, round2 } from './money';

/**
 * La regla 50/30/20 se guarda en puntos básicos enteros (1 % = 100 bps) para
 * evitar errores de coma flotante: 5000 + 3000 + 2000 = 10000.
 */
export interface Rule {
  needsBps: number;
  wantsBps: number;
  savingsBps: number;
}

export const TOTAL_BPS = 10_000;
export const DEFAULT_RULE: Rule = { needsBps: 5000, wantsBps: 3000, savingsBps: 2000 };
/** El ahorro del 20 % es lo último que se sacrifica al ajustar la regla. */
export const RECOMMENDED_SAVINGS_BPS = 2000;

const PERCENT_FORMAT = new Intl.NumberFormat('es-DO', { maximumFractionDigits: 2 });

export function ruleSumBps(rule: Rule): number {
  return rule.needsBps + rule.wantsBps + rule.savingsBps;
}

export function isValidRule(rule: Rule): boolean {
  const values = [rule.needsBps, rule.wantsBps, rule.savingsBps];
  if (!values.every((value) => Number.isInteger(value) && value >= 0 && value <= TOTAL_BPS)) {
    return false;
  }
  return values.reduce((sum, value) => sum + value, 0) === TOTAL_BPS;
}

export function areRulesEqual(a: Rule, b: Rule): boolean {
  return a.needsBps === b.needsBps && a.wantsBps === b.wantsBps && a.savingsBps === b.savingsBps;
}

/** 5000 -> 50; 3333 -> 33.33 */
export function bpsToPercent(bps: number): number {
  return round2(bps / 100);
}

export function percentToBps(percent: number): number {
  return Math.round(percent * 100);
}

/** 5000 -> "50 %"; 3333 -> "33.33 %" */
export function formatBpsPercent(bps: number): string {
  return `${PERCENT_FORMAT.format(bpsToPercent(bps))} %`;
}

/** {5000,3000,2000} -> "50/30/20" */
export function formatRuleLabel(rule: Rule): string {
  return [rule.needsBps, rule.wantsBps, rule.savingsBps]
    .map((bps) => PERCENT_FORMAT.format(bpsToPercent(bps)))
    .join('/');
}

/** Convierte porcentajes (50, 30, 20) a regla en bps. Devuelve null si no suman 100 %. */
export function ruleFromPercentages(
  needsPercent: number,
  wantsPercent: number,
  savingsPercent: number,
): Rule | null {
  const values = [needsPercent, wantsPercent, savingsPercent];
  if (values.some((value) => !Number.isFinite(value) || value < 0 || value > 100)) return null;
  const rule: Rule = {
    needsBps: percentToBps(needsPercent),
    wantsBps: percentToBps(wantsPercent),
    savingsBps: percentToBps(savingsPercent),
  };
  return isValidRule(rule) ? rule : null;
}

/**
 * Reparte `amountCents` según pesos en bps usando el método del mayor resto:
 * 1) se asigna la parte entera (floor) de cada participación;
 * 2) los centavos sobrantes se entregan, uno a uno, a quienes tengan el mayor
 *    residuo fraccionario (empates: primero el índice menor).
 * El resultado siempre suma exactamente `amountCents`.
 */
export function allocateByBps(amountCents: number, bps: number[]): number[] {
  if (!Number.isSafeInteger(amountCents))
    throw new Error('El monto debe ser un entero de centavos');
  if (bps.length === 0) return [];
  if (bps.some((value) => !Number.isInteger(value) || value < 0)) {
    throw new Error('Los pesos deben ser enteros no negativos');
  }
  const totalBps = bps.reduce((sum, value) => sum + value, 0);
  if (totalBps <= 0) throw new Error('La suma de pesos debe ser mayor que cero');

  const sign = amountCents < 0 ? -1 : 1;
  const abs = Math.abs(amountCents);
  const floors: number[] = [];
  const remainders: { index: number; remainder: number }[] = [];

  bps.forEach((weight, index) => {
    const numerator = abs * weight;
    floors.push(Math.floor(numerator / totalBps));
    remainders.push({ index, remainder: numerator % totalBps });
  });

  let leftover = abs - floors.reduce((sum, value) => sum + value, 0);
  const order = [...remainders].sort((a, b) =>
    b.remainder !== a.remainder ? b.remainder - a.remainder : a.index - b.index,
  );
  for (const { index } of order) {
    if (leftover <= 0) break;
    floors[index] = (floors[index] ?? 0) + 1;
    leftover -= 1;
  }

  return floors.map((value) => sign * value);
}

export interface Allocation {
  needsCents: number;
  wantsCents: number;
  savingsCents: number;
}

/** Reparte el ingreso neto en los tres sobres. */
export function allocateIncome(netCents: number, rule: Rule): Allocation {
  if (!isValidRule(rule)) throw new Error('Regla 50/30/20 inválida');
  const [needsCents = 0, wantsCents = 0, savingsCents = 0] = allocateByBps(netCents, [
    rule.needsBps,
    rule.wantsBps,
    rule.savingsBps,
  ]);
  return { needsCents, wantsCents, savingsCents };
}

export interface FeasibilityInput {
  netMonthlyCents: number;
  /** Suma mensual de gastos fijos de necesidad (alquiler, servicios, teléfono, etc.). */
  fixedNeedsCents: number;
  /** Regla de referencia; por defecto 50/30/20. */
  rule?: Rule;
}

export interface FeasibilityResult {
  /** true si los gastos fijos de necesidad caben en el % de necesidades de la regla. */
  feasible: boolean;
  rule: Rule;
  allocation: Allocation;
  fixedNeedsCents: number;
  /** % del ingreso que ocupan los gastos fijos de necesidad (2 decimales). */
  fixedNeedsPct: number;
  /** Punto básico mínimo de "necesidades" para cubrir los fijos (redondeado hacia arriba, tope 100 %). */
  maxNeedsShareBps: number;
  /** Cuánto falta para cubrir los fijos con el sobre de necesidades (0 si caben). */
  needsGapCents: number;
  /** Cuánto sobra del sobre de necesidades después de fijos (0 si no caben). */
  needsSurplusCents: number;
  /** Regla ajustada que cubre los fijos reduciendo primero Deseos y protegiendo el ahorro. null si es imposible. */
  adjustedRule: Rule | null;
  adjustedAllocation: Allocation | null;
  /** true si la regla ajustada conserva (o supera) el % de ahorro de la regla de referencia. */
  savingsPreserved: boolean;
  /** Solo si los fijos superan el ingreso neto: monto del déficit estructural. */
  fixedNeedsExceedIncomeCents: number;
  message: string;
}

/**
 * Diagnóstico de viabilidad de la regla 50/30/20 frente a los gastos fijos de necesidad.
 * Si los fijos no caben, propone una regla ajustada (sube Necesidades, baja Deseos primero
 * y solo toca Ahorro si es inevitable) o, si los fijos superan el ingreso, lo advierte.
 */
export function feasibilityCheck(input: FeasibilityInput): FeasibilityResult {
  const { netMonthlyCents, fixedNeedsCents } = input;
  const rule = input.rule ?? DEFAULT_RULE;

  if (!Number.isSafeInteger(netMonthlyCents) || netMonthlyCents <= 0) {
    throw new Error('El ingreso neto mensual debe ser mayor que cero');
  }
  if (!Number.isSafeInteger(fixedNeedsCents) || fixedNeedsCents < 0) {
    throw new Error('Los gastos fijos de necesidad no pueden ser negativos');
  }
  if (!isValidRule(rule)) throw new Error('Regla 50/30/20 inválida');

  const allocation = allocateIncome(netMonthlyCents, rule);
  const fixedNeedsPct = percentage(fixedNeedsCents, netMonthlyCents);

  if (fixedNeedsCents <= allocation.needsCents) {
    const surplus = allocation.needsCents - fixedNeedsCents;
    return {
      feasible: true,
      rule,
      allocation,
      fixedNeedsCents,
      fixedNeedsPct,
      maxNeedsShareBps: rule.needsBps,
      needsGapCents: 0,
      needsSurplusCents: surplus,
      adjustedRule: rule,
      adjustedAllocation: allocation,
      savingsPreserved: true,
      fixedNeedsExceedIncomeCents: 0,
      message: `Tus gastos fijos de necesidad (${formatDop(fixedNeedsCents)}) caben en tu ${formatBpsPercent(rule.needsBps)} de necesidades (${formatDop(allocation.needsCents)}). Te quedan ${formatDop(surplus)} para necesidades variables como supermercado y transporte.`,
    };
  }

  const gap = fixedNeedsCents - allocation.needsCents;

  if (fixedNeedsCents > netMonthlyCents) {
    const deficit = fixedNeedsCents - netMonthlyCents;
    return {
      feasible: false,
      rule,
      allocation,
      fixedNeedsCents,
      fixedNeedsPct,
      maxNeedsShareBps: TOTAL_BPS,
      needsGapCents: gap,
      needsSurplusCents: 0,
      adjustedRule: null,
      adjustedAllocation: null,
      savingsPreserved: false,
      fixedNeedsExceedIncomeCents: deficit,
      message: `Tus gastos fijos de necesidad (${formatDop(fixedNeedsCents)}) superan tu ingreso neto (${formatDop(netMonthlyCents)}) por ${formatDop(deficit)}. Necesitas reducirlos o aumentar tus ingresos antes de aplicar la regla.`,
    };
  }

  // Subimos Necesidades justo lo necesario para cubrir los fijos (hacia arriba, en bps).
  const maxNeedsShareBps = Math.min(
    TOTAL_BPS,
    Math.ceil((fixedNeedsCents * TOTAL_BPS) / netMonthlyCents),
  );
  const remainingBps = TOTAL_BPS - maxNeedsShareBps;
  const savingsPreserved = remainingBps >= rule.savingsBps;
  const savingsBps = savingsPreserved ? rule.savingsBps : remainingBps;
  const wantsBps = remainingBps - savingsBps;
  const adjustedRule: Rule = { needsBps: maxNeedsShareBps, wantsBps, savingsBps };
  const adjustedAllocation = allocateIncome(netMonthlyCents, adjustedRule);

  const message = savingsPreserved
    ? `Tus gastos fijos de necesidad ocupan ${formatBpsPercent(feasibilityShareBps(fixedNeedsCents, netMonthlyCents))} de tu ingreso, por encima del ${formatBpsPercent(rule.needsBps)}. Para mantener tu ahorro en ${formatBpsPercent(rule.savingsBps)}, ajusta tu regla a ${formatRuleLabel(adjustedRule)}.`
    : `Tus gastos fijos de necesidad ocupan ${formatBpsPercent(feasibilityShareBps(fixedNeedsCents, netMonthlyCents))} de tu ingreso. Ajustar tu regla a ${formatRuleLabel(adjustedRule)} cubriría tus fijos, pero tu ahorro bajaría a ${formatBpsPercent(adjustedRule.savingsBps)}.`;

  return {
    feasible: false,
    rule,
    allocation,
    fixedNeedsCents,
    fixedNeedsPct,
    maxNeedsShareBps,
    needsGapCents: gap,
    needsSurplusCents: 0,
    adjustedRule,
    adjustedAllocation,
    savingsPreserved,
    fixedNeedsExceedIncomeCents: 0,
    message,
  };
}

function feasibilityShareBps(fixedNeedsCents: number, netMonthlyCents: number): number {
  return Math.round((fixedNeedsCents * TOTAL_BPS) / netMonthlyCents);
}
