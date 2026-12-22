import { percentage } from './money';
import { allocateIncome, type Rule } from './rule';

export interface WhatIfInput {
  netMonthlyCents: number;
  rule: Rule;
  /** Recortes mensuales simulados sobre gastos variables de Necesidades y/o Deseos. */
  reductions?: { needsCents?: number; wantsCents?: number };
  /** Horizonte de proyección en meses (por defecto 12). */
  months?: number;
  /** Ahorro que la persona ya tiene hoy (opcional). */
  currentSavingsCents?: number;
}

export interface WhatIfScenario {
  needsSpendCents: number;
  wantsSpendCents: number;
  monthlySavingsCents: number;
  savingsRatePct: number;
  savingsRateBps: number;
  /** Ahorro acumulado al final del horizonte. */
  projectedCents: number;
}

export interface WhatIfResult {
  months: number;
  baseline: WhatIfScenario;
  scenario: WhatIfScenario;
  deltaMonthlySavingsCents: number;
  deltaProjectedCents: number;
  /** Recortes realmente aplicados (limitados a lo asignado a cada sobre). */
  appliedReductions: { needsCents: number; wantsCents: number };
}

/**
 * Simulador "¿Y si…?": si recortas X en Necesidades variables y/o Y en Deseos,
 * ese dinero se redirige al ahorro. Responde cuánto cambia la tasa de ahorro
 * y cuánto habrías acumulado en `months` meses.
 */
export function simulateWhatIf(input: WhatIfInput): WhatIfResult {
  const { netMonthlyCents, rule } = input;
  if (!Number.isSafeInteger(netMonthlyCents) || netMonthlyCents <= 0) {
    throw new Error('El ingreso neto mensual debe ser mayor que cero');
  }
  const months = Math.min(600, Math.max(1, Math.trunc(input.months ?? 12)));
  const currentSavings = Math.max(0, Math.round(input.currentSavingsCents ?? 0));
  const allocation = allocateIncome(netMonthlyCents, rule);

  const clampReduction = (value: number | undefined, max: number): number => {
    if (value === undefined || !Number.isFinite(value)) return 0;
    return Math.min(max, Math.max(0, Math.round(value)));
  };

  const needsCut = clampReduction(input.reductions?.needsCents, allocation.needsCents);
  const wantsCut = clampReduction(input.reductions?.wantsCents, allocation.wantsCents);

  const buildScenario = (
    needsSpend: number,
    wantsSpend: number,
    monthlySavings: number,
  ): WhatIfScenario => {
    const rateBps = Math.round((monthlySavings / netMonthlyCents) * 10_000);
    return {
      needsSpendCents: needsSpend,
      wantsSpendCents: wantsSpend,
      monthlySavingsCents: monthlySavings,
      savingsRatePct: percentage(monthlySavings, netMonthlyCents),
      savingsRateBps: rateBps,
      projectedCents: currentSavings + monthlySavings * months,
    };
  };

  const baseline = buildScenario(
    allocation.needsCents,
    allocation.wantsCents,
    allocation.savingsCents,
  );
  const scenario = buildScenario(
    allocation.needsCents - needsCut,
    allocation.wantsCents - wantsCut,
    allocation.savingsCents + needsCut + wantsCut,
  );

  return {
    months,
    baseline,
    scenario,
    deltaMonthlySavingsCents: scenario.monthlySavingsCents - baseline.monthlySavingsCents,
    deltaProjectedCents: scenario.projectedCents - baseline.projectedCents,
    appliedReductions: { needsCents: needsCut, wantsCents: wantsCut },
  };
}
