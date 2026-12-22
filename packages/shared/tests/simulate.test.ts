import { describe, expect, it } from 'vitest';
import { DEFAULT_RULE } from '../src/rule';
import { simulateWhatIf } from '../src/simulate';

describe('simulateWhatIf', () => {
  it('sin recortes, el escenario es igual a la línea base', () => {
    const result = simulateWhatIf({ netMonthlyCents: 4_800_000, rule: DEFAULT_RULE });
    expect(result.months).toBe(12);
    expect(result.baseline).toEqual({
      needsSpendCents: 2_400_000,
      wantsSpendCents: 1_440_000,
      monthlySavingsCents: 960_000,
      savingsRatePct: 20,
      savingsRateBps: 2000,
      projectedCents: 11_520_000,
    });
    expect(result.scenario).toEqual(result.baseline);
    expect(result.deltaMonthlySavingsCents).toBe(0);
    expect(result.deltaProjectedCents).toBe(0);
  });

  it('recortar RD$2,000 en Deseos sube el ahorro a 24.17 % y suma RD$2,400,000 al año', () => {
    const result = simulateWhatIf({
      netMonthlyCents: 4_800_000,
      rule: DEFAULT_RULE,
      reductions: { wantsCents: 200_000 },
    });
    expect(result.scenario).toEqual({
      needsSpendCents: 2_400_000,
      wantsSpendCents: 1_240_000,
      monthlySavingsCents: 1_160_000,
      savingsRatePct: 24.17,
      savingsRateBps: 2417,
      projectedCents: 13_920_000,
    });
    expect(result.deltaMonthlySavingsCents).toBe(200_000);
    expect(result.deltaProjectedCents).toBe(2_400_000);
    expect(result.appliedReductions).toEqual({ needsCents: 0, wantsCents: 200_000 });
  });

  it('combina recortes en ambos sobres y respeta el horizonte y el ahorro actual', () => {
    const result = simulateWhatIf({
      netMonthlyCents: 4_800_000,
      rule: DEFAULT_RULE,
      reductions: { needsCents: 100_000, wantsCents: 150_000 },
      months: 6,
      currentSavingsCents: 500_000,
    });
    expect(result.months).toBe(6);
    expect(result.baseline.projectedCents).toBe(6_260_000);
    expect(result.scenario.monthlySavingsCents).toBe(1_210_000);
    expect(result.scenario.projectedCents).toBe(500_000 + 1_210_000 * 6);
    expect(result.deltaMonthlySavingsCents).toBe(250_000);
    expect(result.deltaProjectedCents).toBe(1_500_000);
    expect(result.scenario.savingsRatePct).toBe(25.21);
  });

  it('limita los recortes a lo asignado a cada sobre', () => {
    const result = simulateWhatIf({
      netMonthlyCents: 4_800_000,
      rule: DEFAULT_RULE,
      reductions: { needsCents: 9_999_999, wantsCents: 9_999_999 },
    });
    expect(result.appliedReductions).toEqual({ needsCents: 2_400_000, wantsCents: 1_440_000 });
    // 960,000 de ahorro base + 2,400,000 + 1,440,000 redirigidos = todo el ingreso (100 %).
    expect(result.scenario.monthlySavingsCents).toBe(4_800_000);
    expect(result.scenario.savingsRatePct).toBe(100);
    expect(result.scenario.needsSpendCents).toBe(0);
    expect(result.scenario.wantsSpendCents).toBe(0);
    expect(result.deltaProjectedCents).toBe((4_800_000 - 960_000) * 12);
  });

  it('ignora recortes negativos o no finitos', () => {
    const result = simulateWhatIf({
      netMonthlyCents: 4_800_000,
      rule: DEFAULT_RULE,
      reductions: { needsCents: -50_000, wantsCents: Number.NaN },
    });
    expect(result.appliedReductions).toEqual({ needsCents: 0, wantsCents: 0 });
    expect(result.deltaMonthlySavingsCents).toBe(0);
  });

  it('limita el horizonte entre 1 y 600 meses', () => {
    expect(
      simulateWhatIf({ netMonthlyCents: 4_800_000, rule: DEFAULT_RULE, months: 0 }).months,
    ).toBe(1);
    expect(
      simulateWhatIf({ netMonthlyCents: 4_800_000, rule: DEFAULT_RULE, months: 9999 }).months,
    ).toBe(600);
  });

  it('rechaza ingresos inválidos o reglas inválidas', () => {
    expect(() => simulateWhatIf({ netMonthlyCents: 0, rule: DEFAULT_RULE })).toThrow();
    expect(() =>
      simulateWhatIf({
        netMonthlyCents: 1000,
        rule: { needsBps: 5000, wantsBps: 3000, savingsBps: 1000 },
      }),
    ).toThrow('Regla 50/30/20 inválida');
  });
});
