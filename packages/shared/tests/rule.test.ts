import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RULE,
  TOTAL_BPS,
  allocateByBps,
  allocateIncome,
  areRulesEqual,
  bpsToPercent,
  feasibilityCheck,
  formatBpsPercent,
  formatRuleLabel,
  isValidRule,
  percentToBps,
  ruleFromPercentages,
  ruleSumBps,
  type Rule,
} from '../src/rule';

const rule = (needsBps: number, wantsBps: number, savingsBps: number): Rule => ({
  needsBps,
  wantsBps,
  savingsBps,
});

describe('validación de la regla', () => {
  it('la regla por defecto es 50/30/20', () => {
    expect(DEFAULT_RULE).toEqual({ needsBps: 5000, wantsBps: 3000, savingsBps: 2000 });
    expect(ruleSumBps(DEFAULT_RULE)).toBe(TOTAL_BPS);
    expect(isValidRule(DEFAULT_RULE)).toBe(true);
  });

  it('rechaza reglas que no suman 100 %, negativas o con decimales', () => {
    expect(isValidRule(rule(5000, 3000, 1900))).toBe(false);
    expect(isValidRule(rule(5000, 3000, 2001))).toBe(false);
    expect(isValidRule(rule(-1, 8001, 2000))).toBe(false);
    expect(isValidRule(rule(5000.5, 2999.5, 2000))).toBe(false);
    expect(isValidRule(rule(10000, 0, 0))).toBe(true);
    expect(isValidRule(rule(0, 0, 10000))).toBe(true);
    expect(isValidRule(rule(11000, 0, 0))).toBe(false);
  });

  it('areRulesEqual compara los tres porcentajes', () => {
    expect(areRulesEqual(DEFAULT_RULE, rule(5000, 3000, 2000))).toBe(true);
    expect(areRulesEqual(DEFAULT_RULE, rule(5500, 2500, 2000))).toBe(false);
  });

  it('convierte entre bps y porcentajes', () => {
    expect(bpsToPercent(5000)).toBe(50);
    expect(bpsToPercent(3333)).toBe(33.33);
    expect(percentToBps(58.33)).toBe(5833);
    expect(formatBpsPercent(5000)).toBe('50 %');
    expect(formatBpsPercent(1792)).toBe('17.92 %');
    expect(formatRuleLabel(DEFAULT_RULE)).toBe('50/30/20');
    expect(formatRuleLabel(rule(5500, 2500, 2000))).toBe('55/25/20');
  });

  it('ruleFromPercentages exige que sumen exactamente 100 %', () => {
    expect(ruleFromPercentages(50, 30, 20)).toEqual(DEFAULT_RULE);
    expect(ruleFromPercentages(58.33, 21.67, 20)).toEqual(rule(5833, 2167, 2000));
    expect(ruleFromPercentages(60, 30, 10)).toEqual(rule(6000, 3000, 1000));
    expect(ruleFromPercentages(50, 30, 19)).toBeNull();
    expect(ruleFromPercentages(50.01, 29.99, 20.01)).toBeNull();
    expect(ruleFromPercentages(100.1, 0, 0)).toBeNull();
    expect(ruleFromPercentages(-10, 80, 30)).toBeNull();
    expect(ruleFromPercentages(Number.NaN, 50, 50)).toBeNull();
  });
});

describe('allocateByBps (método del mayor resto)', () => {
  it('reparte exacto cuando los porcentajes son redondos', () => {
    expect(allocateByBps(4_800_000, [5000, 3000, 2000])).toEqual([2_400_000, 1_440_000, 960_000]);
  });

  it('asigna los centavos sobrantes al mayor residuo', () => {
    expect(allocateByBps(100, [3333, 3334, 3333])).toEqual([33, 34, 33]);
    expect(allocateByBps(101, [5000, 3000, 2000])).toEqual([51, 30, 20]);
    expect(allocateByBps(2, [5000, 3000, 2000])).toEqual([1, 1, 0]);
    expect(allocateByBps(1, [5000, 3000, 2000])).toEqual([1, 0, 0]);
  });

  it('los empates de residuo favorecen al índice menor', () => {
    expect(allocateByBps(1, [5000, 5000])).toEqual([1, 0]);
    expect(allocateByBps(3, [5000, 5000])).toEqual([2, 1]);
    expect(allocateByBps(2, [3333, 3333, 3334])).toEqual([1, 0, 1]);
  });

  it('siempre suma exactamente el monto original (propiedad)', () => {
    const rules: number[][] = [
      [5000, 3000, 2000],
      [3333, 3334, 3333],
      [5500, 2500, 2000],
      [9000, 0, 1000],
      [1, 9998, 1],
      [6000, 2000, 2000],
    ];
    for (const weights of rules) {
      for (let amount = 0; amount <= 2000; amount += 1) {
        const parts = allocateByBps(amount, weights);
        expect(parts.reduce((a, b) => a + b, 0)).toBe(amount);
        expect(parts.every((p) => Number.isInteger(p) && p >= 0)).toBe(true);
      }
    }
  });

  it('maneja montos negativos y listas vacías', () => {
    expect(allocateByBps(-101, [5000, 3000, 2000])).toEqual([-51, -30, -20]);
    expect(allocateByBps(100, [])).toEqual([]);
  });

  it('rechaza entradas inválidas', () => {
    expect(() => allocateByBps(10.5, [5000, 5000])).toThrow();
    expect(() => allocateByBps(100, [-1, 5000])).toThrow();
    expect(() => allocateByBps(100, [1.5, 2])).toThrow();
    expect(() => allocateByBps(100, [0, 0])).toThrow();
  });
});

describe('allocateIncome', () => {
  it('reparte un salario típico de RD$48,000', () => {
    expect(allocateIncome(4_800_000, DEFAULT_RULE)).toEqual({
      needsCents: 2_400_000,
      wantsCents: 1_440_000,
      savingsCents: 960_000,
    });
  });

  it('reparte montos no divisibles sin perder centavos', () => {
    const allocation = allocateIncome(4_500_001, DEFAULT_RULE);
    expect(allocation).toEqual({
      needsCents: 2_250_001,
      wantsCents: 1_350_000,
      savingsCents: 900_000,
    });
    expect(allocation.needsCents + allocation.wantsCents + allocation.savingsCents).toBe(4_500_001);
    expect(allocateIncome(4_500_100, DEFAULT_RULE)).toEqual({
      needsCents: 2_250_050,
      wantsCents: 1_350_030,
      savingsCents: 900_020,
    });
  });

  it('rechaza reglas inválidas', () => {
    expect(() => allocateIncome(1000, rule(5000, 3000, 1000))).toThrow('Regla 50/30/20 inválida');
  });
});

describe('feasibilityCheck', () => {
  it('es viable cuando los gastos fijos caben en el 50 % de necesidades', () => {
    const result = feasibilityCheck({ netMonthlyCents: 4_800_000, fixedNeedsCents: 1_800_000 });
    expect(result.feasible).toBe(true);
    expect(result.needsGapCents).toBe(0);
    expect(result.needsSurplusCents).toBe(600_000);
    expect(result.fixedNeedsPct).toBe(37.5);
    expect(result.maxNeedsShareBps).toBe(5000);
    expect(result.adjustedRule).toEqual(DEFAULT_RULE);
    expect(result.savingsPreserved).toBe(true);
    expect(result.fixedNeedsExceedIncomeCents).toBe(0);
    expect(result.message).toContain('caben en tu 50 % de necesidades');
    expect(result.message).toContain('RD$ 18,000');
    expect(result.message).toContain('RD$ 6,000');
  });

  it('es viable en el límite exacto (fijos = asignación de necesidades)', () => {
    const result = feasibilityCheck({ netMonthlyCents: 4_800_000, fixedNeedsCents: 2_400_000 });
    expect(result.feasible).toBe(true);
    expect(result.needsSurplusCents).toBe(0);
    expect(result.maxNeedsShareBps).toBe(5000);
  });

  it('con fijos en 55 % ajusta a 55/25/20 preservando el ahorro del 20 %', () => {
    const result = feasibilityCheck({ netMonthlyCents: 4_800_000, fixedNeedsCents: 2_640_000 });
    expect(result.feasible).toBe(false);
    expect(result.needsGapCents).toBe(240_000);
    expect(result.fixedNeedsPct).toBe(55);
    expect(result.maxNeedsShareBps).toBe(5500);
    expect(result.adjustedRule).toEqual(rule(5500, 2500, 2000));
    expect(result.adjustedAllocation).toEqual({
      needsCents: 2_640_000,
      wantsCents: 1_200_000,
      savingsCents: 960_000,
    });
    expect(result.savingsPreserved).toBe(true);
    expect(result.message).toContain('55/25/20');
    expect(result.message).toContain('ajusta tu regla');
  });

  it('con fijos en 90 % ajusta a 90/0/10 y avisa que el ahorro baja', () => {
    const result = feasibilityCheck({ netMonthlyCents: 4_800_000, fixedNeedsCents: 4_320_000 });
    expect(result.feasible).toBe(false);
    expect(result.maxNeedsShareBps).toBe(9000);
    expect(result.adjustedRule).toEqual(rule(9000, 0, 1000));
    expect(result.adjustedAllocation).toEqual({
      needsCents: 4_320_000,
      wantsCents: 0,
      savingsCents: 480_000,
    });
    expect(result.savingsPreserved).toBe(false);
    expect(result.message).toContain('ahorro bajaría a 10 %');
    expect(result.message).toContain('90/0/10');
  });

  it('redondea hacia arriba los bps necesarios para cubrir los fijos al centavo', () => {
    const net = 3_000_003;
    const fixed = 1_500_003; // apenas un centavo por encima de la mitad
    const result = feasibilityCheck({ netMonthlyCents: net, fixedNeedsCents: fixed });
    expect(result.feasible).toBe(false);
    expect(result.maxNeedsShareBps).toBe(5001);
    expect(result.adjustedRule).toEqual(rule(5001, 2999, 2000));
    expect(result.adjustedAllocation!.needsCents).toBeGreaterThanOrEqual(fixed);
    expect(result.feasible).toBe(false);
    expect(result.savingsPreserved).toBe(true);
  });

  it('si los fijos superan el ingreso no propone regla y reporta el déficit', () => {
    const result = feasibilityCheck({ netMonthlyCents: 4_800_000, fixedNeedsCents: 5_000_000 });
    expect(result.feasible).toBe(false);
    expect(result.adjustedRule).toBeNull();
    expect(result.adjustedAllocation).toBeNull();
    expect(result.savingsPreserved).toBe(false);
    expect(result.fixedNeedsExceedIncomeCents).toBe(200_000);
    expect(result.needsGapCents).toBe(2_600_000);
    expect(result.maxNeedsShareBps).toBe(10_000);
    expect(result.message).toContain('superan tu ingreso neto');
    expect(result.message).toContain('RD$ 50,000');
    expect(result.message).toContain('RD$ 2,000');
  });

  it('evalúa contra una regla de referencia personalizada', () => {
    const custom = rule(6000, 2000, 2000);
    const fits = feasibilityCheck({
      netMonthlyCents: 4_800_000,
      fixedNeedsCents: 2_700_000,
      rule: custom,
    });
    expect(fits.feasible).toBe(true);
    expect(fits.allocation).toEqual({
      needsCents: 2_880_000,
      wantsCents: 960_000,
      savingsCents: 960_000,
    });
    expect(fits.needsSurplusCents).toBe(180_000);

    const doesNotFit = feasibilityCheck({
      netMonthlyCents: 4_800_000,
      fixedNeedsCents: 3_000_000,
      rule: custom,
    });
    expect(doesNotFit.feasible).toBe(false);
    expect(doesNotFit.adjustedRule).toEqual(rule(6250, 1750, 2000));
    expect(doesNotFit.savingsPreserved).toBe(true);
  });

  it('valida entradas', () => {
    expect(() => feasibilityCheck({ netMonthlyCents: 0, fixedNeedsCents: 0 })).toThrow();
    expect(() => feasibilityCheck({ netMonthlyCents: 1000, fixedNeedsCents: -1 })).toThrow();
    expect(() =>
      feasibilityCheck({ netMonthlyCents: 1000, fixedNeedsCents: 0, rule: rule(5000, 3000, 1000) }),
    ).toThrow('Regla 50/30/20 inválida');
  });
});
