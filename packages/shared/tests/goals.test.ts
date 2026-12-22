import { describe, expect, it } from 'vitest';
import { goalProgress, suggestedMonthlyContribution } from '../src/goals';

describe('goalProgress', () => {
  it('calcula ahorrado, faltante y porcentaje', () => {
    expect(goalProgress(1_000_000, 250_000)).toEqual({
      savedCents: 250_000,
      remainingCents: 750_000,
      pct: 25,
      completed: false,
    });
    expect(goalProgress(3_000_000, 1_000_000)).toMatchObject({ pct: 33.33, completed: false });
  });

  it('marca completada al alcanzar o superar la meta', () => {
    expect(goalProgress(1_000_000, 1_000_000)).toMatchObject({
      remainingCents: 0,
      pct: 100,
      completed: true,
    });
    expect(goalProgress(1_000_000, 1_250_000)).toMatchObject({
      savedCents: 1_250_000,
      remainingCents: 0,
      pct: 125,
      completed: true,
    });
  });

  it('maneja meta cero y valores negativos', () => {
    expect(goalProgress(0, 0)).toEqual({
      savedCents: 0,
      remainingCents: 0,
      pct: 100,
      completed: false,
    });
    expect(goalProgress(500, -100)).toMatchObject({ savedCents: 0, remainingCents: 500, pct: 0 });
  });
});

describe('suggestedMonthlyContribution', () => {
  it('sin fecha límite no sugiere aporte mensual', () => {
    expect(suggestedMonthlyContribution(500_000, null, '2026-12-21')).toBeNull();
  });

  it('sugiere 0 si la meta ya está completa', () => {
    expect(suggestedMonthlyContribution(0, '2027-06-30', '2026-12-21')).toBe(0);
  });

  it('reparte el faltante entre los meses disponibles redondeando a pesos', () => {
    // 100 días -> 4 meses -> 900,000 / 4 = 225,000 centavos (RD$2,250)
    expect(suggestedMonthlyContribution(900_000, '2027-03-31', '2026-12-21')).toBe(225_000);
    // 500,050 centavos en 1 mes -> 5,000.5 pesos -> 5,001 pesos
    expect(suggestedMonthlyContribution(500_050, '2026-12-01', '2026-12-21')).toBe(500_100);
    // 1,000,000 de centavos (RD$10,000) en 12 meses = RD$833.33 -> 834 pesos
    expect(suggestedMonthlyContribution(1_000_000, '2027-12-21', '2026-12-21')).toBe(83_400);
  });
});
