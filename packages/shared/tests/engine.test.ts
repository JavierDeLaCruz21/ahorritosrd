import { describe, expect, it } from 'vitest';
import type { Bucket } from '../src/defaults';
import {
  computeBudgetStatus,
  type BudgetInput,
  type BudgetProfileInput,
  type BudgetTransactionInput,
  type FixedExpenseInput,
} from '../src/engine';
import { DEFAULT_RULE, type Rule } from '../src/rule';

const TODAY = '2026-12-21';

const PROFILE: BudgetProfileInput = {
  monthlyNetIncomeCents: 4_800_000,
  incomeType: 'FIXED',
  frequency: 'SEMIMONTHLY',
  firstPayDay: 15,
  rule: DEFAULT_RULE,
};

function budget(overrides: Partial<BudgetInput> = {}): BudgetInput {
  return {
    month: '2026-12',
    today: TODAY,
    profile: PROFILE,
    transactions: [],
    fixedExpenses: [],
    savingsContributions: [],
    ...overrides,
  };
}

function expense(
  amountCents: number,
  date: string,
  bucket: Bucket,
  extra: Partial<BudgetTransactionInput> = {},
): BudgetTransactionInput {
  return { type: 'EXPENSE', amountCents, date, bucket, ...extra };
}

function income(amountCents: number, date: string): BudgetTransactionInput {
  return { type: 'INCOME', amountCents, date, bucket: null };
}

function fixed(
  id: string,
  amountCents: number,
  bucket: Bucket,
  dueDay: number,
  active = true,
): FixedExpenseInput {
  return { id, name: id, amountCents, bucket, dueDay, active };
}

describe('computeBudgetStatus — caso base', () => {
  it('reparte RD$48,000 en 50/30/20 y calcula el gasto diario seguro del mes', () => {
    const result = computeBudgetStatus(budget());

    expect(result.month).toBe('2026-12');
    expect(result.isCurrentMonth).toBe(true);
    expect(result.isPastMonth).toBe(false);
    expect(result.daysInMonth).toBe(31);
    expect(result.daysElapsed).toBe(21);
    expect(result.daysRemaining).toBe(10);

    // Quincena en curso: 16–31 de diciembre, quedan 11 días incluyendo hoy.
    expect(result.cycle).toEqual({
      start: '2026-12-16',
      end: '2026-12-31',
      index: 1,
      count: 2,
      daysLeft: 11,
    });

    expect(result.income).toEqual({
      expectedCents: 4_800_000,
      receivedCents: 0,
      basisCents: 4_800_000,
    });

    const needs = result.buckets.NEEDS;
    expect(needs.allocatedCents).toBe(2_400_000);
    expect(needs.shareBps).toBe(5000);
    expect(needs.pctUsed).toBe(0);
    expect(needs.availableCents).toBe(2_400_000);
    expect(needs.status).toBe('ON_TRACK');
    // 2,400,000 / 11 = 218,181.8
    expect(needs.safeDailyCents).toBe(218_181);

    const wants = result.buckets.WANTS;
    expect(wants.allocatedCents).toBe(1_440_000);
    expect(wants.shareBps).toBe(3000);
    expect(wants.status).toBe('ON_TRACK');
    // 1,440,000 / 11 = 130,909.09
    expect(wants.safeDailyCents).toBe(130_909);

    const savings = result.buckets.SAVINGS;
    expect(savings.allocatedCents).toBe(960_000);
    expect(savings.shareBps).toBe(2000);
    expect(savings.status).toBe('ON_TRACK');
    expect(savings.safeDailyCents).toBeNull();

    expect(result.totals).toEqual({
      allocatedCents: 4_800_000,
      spentCents: 0,
      committedCents: 0,
      availableCents: 4_800_000,
      savedCents: 0,
      savingsRatePct: 0,
    });

    expect(result.health).toBe('GOOD');
    // Antes de recibir ingreso no se naggea con alertas de ahorro.
    expect(result.alerts).toEqual([]);
    expect(result.suggestions).toEqual([]);
  });

  it('con frecuencia mensual el ciclo es el mes completo y el gasto diario usa 31 días', () => {
    const result = computeBudgetStatus(
      budget({
        today: '2026-12-01',
        profile: { ...PROFILE, frequency: 'MONTHLY' },
      }),
    );
    expect(result.daysElapsed).toBe(1);
    expect(result.daysRemaining).toBe(30);
    expect(result.cycle).toEqual({
      start: '2026-12-01',
      end: '2026-12-31',
      index: 0,
      count: 1,
      daysLeft: 31,
    });
    // 2,400,000 / 31 = 77,419.35
    expect(result.buckets.NEEDS.safeDailyCents).toBe(77_419);
    // 1,440,000 / 31 = 46,451.61
    expect(result.buckets.WANTS.safeDailyCents).toBe(46_451);
  });

  it('en el primer día de la quincena (día 1) el ciclo es el primer segmento', () => {
    const result = computeBudgetStatus(budget({ today: '2026-12-01' }));
    expect(result.cycle).toEqual({
      start: '2026-12-01',
      end: '2026-12-15',
      index: 0,
      count: 2,
      daysLeft: 15,
    });
    expect(result.buckets.WANTS.safeDailyCents).toBe(46_451);
  });
});

describe('computeBudgetStatus — gastos fijos', () => {
  it('reserva los gastos fijos activos aún no pagados dentro de su sobre', () => {
    const result = computeBudgetStatus(
      budget({
        fixedExpenses: [
          fixed('rent', 1_400_000, 'NEEDS', 1),
          fixed('internet', 350_000, 'NEEDS', 20),
          fixed('gym', 60_000, 'WANTS', 25),
          fixed('old', 500_000, 'NEEDS', 5, false),
        ],
      }),
    );

    const needs = result.buckets.NEEDS;
    expect(needs.spentCents).toBe(0);
    expect(needs.committedCents).toBe(1_750_000);
    expect(needs.availableCents).toBe(650_000);
    expect(needs.pctUsed).toBe(72.92);
    expect(needs.projectedCents).toBe(1_750_000);
    expect(needs.status).toBe('ON_TRACK');
    // 650,000 / 11 = 59,090.9
    expect(needs.safeDailyCents).toBe(59_090);

    const wants = result.buckets.WANTS;
    expect(wants.committedCents).toBe(60_000);
    expect(wants.availableCents).toBe(1_380_000);
    expect(wants.pctUsed).toBe(4.17);
    expect(wants.status).toBe('ON_TRACK');
    // 1,380,000 / 11 = 125,454.5
    expect(wants.safeDailyCents).toBe(125_454);

    expect(result.totals.committedCents).toBe(1_810_000);
    expect(result.totals.availableCents).toBe(2_990_000);
    expect(result.alerts).toEqual([]);
    expect(result.health).toBe('GOOD');
  });

  it('un gasto vinculado a un fijo lo marca como pagado y no lo reserva otra vez', () => {
    const result = computeBudgetStatus(
      budget({
        transactions: [expense(1_400_000, '2026-12-01', 'NEEDS', { fixedExpenseId: 'rent' })],
        fixedExpenses: [
          fixed('rent', 1_400_000, 'NEEDS', 1),
          fixed('internet', 350_000, 'NEEDS', 20),
        ],
      }),
    );
    const needs = result.buckets.NEEDS;
    expect(needs.spentCents).toBe(1_400_000);
    expect(needs.committedCents).toBe(350_000);
    expect(needs.availableCents).toBe(650_000);
    expect(needs.pctUsed).toBe(72.92);
    expect(needs.projectedCents).toBe(1_750_000);
  });

  it('la proyección extrapola solo el gasto variable y no el fijo ya pagado', () => {
    const result = computeBudgetStatus(
      budget({
        today: '2026-12-05',
        transactions: [
          expense(89_000, '2026-12-03', 'WANTS', { fixedExpenseId: 'streaming' }),
          expense(50_000, '2026-12-05', 'WANTS'),
        ],
        fixedExpenses: [fixed('streaming', 89_000, 'WANTS', 3)],
      }),
    );
    const wants = result.buckets.WANTS;
    expect(wants.spentCents).toBe(139_000);
    expect(wants.committedCents).toBe(0);
    expect(wants.pctUsed).toBe(9.65);
    // 139,000 + round(50,000 / 5 * 26) = 139,000 + 260,000
    expect(wants.projectedCents).toBe(399_000);
    expect(wants.status).toBe('ON_TRACK');
    expect(wants.safeDailyCents).toBe(48_185);
  });
});

describe('computeBudgetStatus — ahorro y aportes', () => {
  it('marca retraso en el ahorro cuando ya se recibió ingreso y no se ha apartado nada', () => {
    const result = computeBudgetStatus(budget({ transactions: [income(2_400_000, '2026-12-15')] }));
    expect(result.income).toEqual({
      expectedCents: 4_800_000,
      receivedCents: 2_400_000,
      basisCents: 4_800_000,
    });
    expect(result.buckets.SAVINGS.status).toBe('WATCH');
    expect(result.health).toBe('AT_RISK');
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0]).toMatchObject({
      code: 'SAVINGS_BEHIND',
      severity: 'warning',
      bucket: 'SAVINGS',
    });
    expect(result.alerts[0]!.message).toBe(
      'Vas por detrás de tu meta de ahorro: llevas RD$ 0 de RD$ 9,600. Te faltan RD$ 9,600 para completar tu 20 %.',
    );
    expect(result.suggestions).toEqual([
      {
        code: 'SAVINGS_TOPUP',
        bucket: 'SAVINGS',
        message: 'Aparta RD$ 9,600 de tu próximo ingreso para completar tu 20 % de ahorro.',
      },
    ]);
  });

  it('con la mitad del ahorro apartado (proporcional al ingreso recibido) va al día', () => {
    const result = computeBudgetStatus(
      budget({
        transactions: [income(2_400_000, '2026-12-15')],
        savingsContributions: [{ amountCents: 480_000, date: '2026-12-16' }],
      }),
    );
    const savings = result.buckets.SAVINGS;
    expect(savings.spentCents).toBe(480_000);
    expect(savings.pctUsed).toBe(50);
    expect(savings.availableCents).toBe(480_000);
    expect(savings.status).toBe('ON_TRACK');
    expect(result.alerts.map((a) => a.code)).toEqual(['SAVINGS_PENDING']);
    expect(result.alerts[0]!.message).toBe(
      'Aún tienes RD$ 4,800 sin apartar de tu 20 % de ahorro.',
    );
    expect(result.health).toBe('GOOD');
    expect(result.suggestions).toEqual([]);
    expect(result.totals.savedCents).toBe(480_000);
    expect(result.totals.savingsRatePct).toBe(10);
  });

  it('celebra cuando se completa el 20 % de ahorro', () => {
    const result = computeBudgetStatus(
      budget({
        transactions: [income(2_400_000, '2026-12-15')],
        savingsContributions: [
          { amountCents: 500_000, date: '2026-12-16' },
          { amountCents: 460_000, date: '2026-12-18' },
        ],
      }),
    );
    const savings = result.buckets.SAVINGS;
    expect(savings.spentCents).toBe(960_000);
    expect(savings.pctUsed).toBe(100);
    expect(savings.availableCents).toBe(0);
    expect(savings.status).toBe('ON_TRACK');
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0]).toMatchObject({
      code: 'SAVINGS_MET',
      severity: 'success',
      bucket: 'SAVINGS',
    });
    expect(result.alerts[0]!.message).toBe(
      '¡Cumpliste tu meta de ahorro! Apartaste RD$ 9,600 (20 % de tu ingreso).',
    );
    expect(result.health).toBe('GOOD');
  });

  it('ahorrar de más mantiene el sobre en verde (nunca OVER)', () => {
    const result = computeBudgetStatus(
      budget({
        transactions: [income(4_800_000, '2026-12-15')],
        savingsContributions: [{ amountCents: 1_200_000, date: '2026-12-16' }],
      }),
    );
    const savings = result.buckets.SAVINGS;
    expect(savings.spentCents).toBe(1_200_000);
    expect(savings.status).toBe('ON_TRACK');
    expect(savings.availableCents).toBe(-240_000);
    expect(savings.pctUsed).toBe(125);
    expect(result.totals.savedCents).toBe(1_200_000);
    expect(result.totals.savingsRatePct).toBe(25);
    expect(result.health).toBe('GOOD');
  });
});

describe('computeBudgetStatus — alertas y sugerencias', () => {
  it('avisa WATCH exactamente al llegar al 80 % del sobre', () => {
    const result = computeBudgetStatus(
      budget({ transactions: [expense(1_152_000, '2026-12-05', 'WANTS')] }),
    );
    const wants = result.buckets.WANTS;
    expect(wants.pctUsed).toBe(80);
    expect(wants.status).toBe('WATCH');
    expect(wants.availableCents).toBe(288_000);
    // 288,000 / 11 = 26,181.8
    expect(wants.safeDailyCents).toBe(26_181);
    expect(result.alerts.map((a) => a.code)).toEqual(['WANTS_WATCH']);
    expect(result.alerts[0]!.message).toBe(
      'Deudas: llevas el 80 % de tu sobre. Te quedan RD$ 2,880 para el resto del mes (RD$ 261.81 al día).',
    );
    expect(result.suggestions).toEqual([]);
    expect(result.health).toBe('AT_RISK');
  });

  it('avisa WATCH cuando la proyección supera la meta aunque el % usado sea bajo', () => {
    const result = computeBudgetStatus(
      budget({ transactions: [expense(1_000_000, '2026-12-21', 'WANTS')] }),
    );
    const wants = result.buckets.WANTS;
    expect(wants.pctUsed).toBe(69.44);
    expect(wants.projectedCents).toBe(1_476_190);
    expect(wants.projectedPct).toBe(102.51);
    expect(wants.status).toBe('WATCH');
    expect(wants.safeDailyCents).toBe(40_000);
    expect(result.alerts[0]!.message).toBe(
      'Deudas: llevas el 69.44 % de tu sobre. Te quedan RD$ 4,400 para el resto del mes (RD$ 400 al día).',
    );
    expect(result.health).toBe('AT_RISK');
  });

  it('marca OVER cuando las necesidades superan su meta y sugiere cubrir el exceso', () => {
    const result = computeBudgetStatus(
      budget({
        fixedExpenses: [
          fixed('rent', 1_400_000, 'NEEDS', 1),
          fixed('services', 1_100_000, 'NEEDS', 20),
        ],
      }),
    );
    const needs = result.buckets.NEEDS;
    expect(needs.spentCents + needs.committedCents).toBe(2_500_000);
    expect(needs.availableCents).toBe(-100_000);
    expect(needs.pctUsed).toBe(104.17);
    expect(needs.status).toBe('OVER');
    expect(needs.safeDailyCents).toBe(0);
    expect(result.alerts.map((a) => a.code)).toEqual(['NEEDS_OVER']);
    expect(result.alerts[0]!.message).toBe(
      'Necesidades: te pasaste RD$ 1,000 de tu meta (llevas RD$ 25,000 de RD$ 24,000).',
    );
    expect(result.suggestions).toEqual([
      {
        code: 'NEEDS_COVER',
        bucket: 'NEEDS',
        message:
          'Para cubrir el exceso de Necesidades (RD$ 1,000), recorta ese monto en tus próximos gastos de necesidades o cúbrelo desde otro sobre.',
      },
      {
        code: 'NEEDS_FROM_SAVINGS',
        bucket: 'NEEDS',
        message:
          'Si cubres el exceso de Necesidades con tu ahorro, tu tasa de ahorro bajaría a 17.92 %.',
      },
    ]);
    // El total aún no supera el ingreso: es riesgo, no crítico.
    expect(result.totals.availableCents).toBe(2_300_000);
    expect(result.health).toBe('AT_RISK');
  });

  it('no sugiere usar el ahorro si el exceso es mayor que todo el sobre de ahorro', () => {
    const result = computeBudgetStatus(
      budget({ transactions: [expense(2_640_000, '2026-12-10', 'WANTS')] }),
    );
    const wants = result.buckets.WANTS;
    expect(wants.availableCents).toBe(-1_200_000);
    expect(wants.pctUsed).toBe(183.33);
    expect(wants.status).toBe('OVER');
    expect(result.alerts.map((a) => a.code)).toEqual(['WANTS_OVER']);
    expect(result.alerts[0]!.message).toBe(
      'Deudas: te pasaste RD$ 12,000 de tu meta (llevas RD$ 26,400 de RD$ 14,400).',
    );
    expect(result.suggestions).toEqual([
      {
        code: 'WANTS_COVER',
        bucket: 'WANTS',
        message:
          'Para cubrir el exceso de Deudas (RD$ 12,000), recorta ese monto en tus próximos gastos de deudas o cúbrelo desde otro sobre.',
      },
    ]);
    expect(result.health).toBe('AT_RISK');
  });

  it('marca CRITICAL y alerta OVERSPENT cuando el gasto total supera el ingreso base', () => {
    const result = computeBudgetStatus(
      budget({
        transactions: [
          expense(3_000_000, '2026-12-10', 'NEEDS'),
          expense(2_100_000, '2026-12-10', 'WANTS'),
        ],
      }),
    );
    expect(result.buckets.NEEDS.status).toBe('OVER');
    expect(result.buckets.WANTS.status).toBe('OVER');
    // Sin ingresos registrados todavía, el ahorro no marca retraso.
    expect(result.buckets.SAVINGS.status).toBe('ON_TRACK');
    expect(result.totals.spentCents).toBe(5_100_000);
    expect(result.totals.availableCents).toBe(-300_000);
    expect(result.health).toBe('CRITICAL');
    expect(result.alerts.map((a) => a.code)).toEqual(['OVERSPENT', 'NEEDS_OVER', 'WANTS_OVER']);
    expect(result.alerts[0]!.message).toBe(
      'Tus gastos del mes superan tu ingreso base en RD$ 3,000.',
    );
    expect(result.suggestions.map((s) => s.code)).toEqual([
      'NEEDS_COVER',
      'NEEDS_FROM_SAVINGS',
      'WANTS_COVER',
      'WANTS_FROM_SAVINGS',
    ]);
    expect(result.suggestions[1]!.message).toBe(
      'Si cubres el exceso de Necesidades con tu ahorro, tu tasa de ahorro bajaría a 7.5 %.',
    );
    expect(result.suggestions[3]!.message).toBe(
      'Si cubres el exceso de Deudas con tu ahorro, tu tasa de ahorro bajaría a 6.25 %.',
    );
  });
});

describe('computeBudgetStatus — ingresos variables y reglas personalizadas', () => {
  it('si el ingreso recibido supera la base, los sobres crecen', () => {
    const result = computeBudgetStatus(
      budget({
        profile: { ...PROFILE, incomeType: 'VARIABLE' },
        transactions: [income(6_000_000, '2026-12-15')],
      }),
    );
    expect(result.income).toEqual({
      expectedCents: 4_800_000,
      receivedCents: 6_000_000,
      basisCents: 6_000_000,
    });
    expect(result.buckets.NEEDS.allocatedCents).toBe(3_000_000);
    expect(result.buckets.WANTS.allocatedCents).toBe(1_800_000);
    expect(result.buckets.SAVINGS.allocatedCents).toBe(1_200_000);
    expect(result.buckets.SAVINGS.status).toBe('WATCH');
  });

  it('respeta una regla ajustada (55/25/20)', () => {
    const rule: Rule = { needsBps: 5500, wantsBps: 2500, savingsBps: 2000 };
    const result = computeBudgetStatus(budget({ profile: { ...PROFILE, rule } }));
    expect(result.buckets.NEEDS.allocatedCents).toBe(2_640_000);
    expect(result.buckets.NEEDS.shareBps).toBe(5500);
    expect(result.buckets.WANTS.allocatedCents).toBe(1_200_000);
    expect(result.buckets.SAVINGS.allocatedCents).toBe(960_000);
    expect(result.rule).toEqual(rule);
  });

  it('no pierde centavos cuando el ingreso no es divisible entre los porcentajes', () => {
    const result = computeBudgetStatus(
      budget({ profile: { ...PROFILE, monthlyNetIncomeCents: 4_500_001 } }),
    );
    expect(result.buckets.NEEDS.allocatedCents).toBe(2_250_001);
    expect(result.buckets.WANTS.allocatedCents).toBe(1_350_000);
    expect(result.buckets.SAVINGS.allocatedCents).toBe(900_000);
    expect(result.totals.allocatedCents).toBe(4_500_001);
  });
});

describe('computeBudgetStatus — meses pasados y fechas', () => {
  it('evalúa un mes cerrado con lo realmente recibido y sin gasto diario', () => {
    const result = computeBudgetStatus(
      budget({
        month: '2026-11',
        transactions: [
          income(4_800_000, '2026-11-15'),
          expense(2_000_000, '2026-11-05', 'NEEDS'),
          expense(1_000_000, '2026-11-10', 'WANTS'),
        ],
        savingsContributions: [{ amountCents: 500_000, date: '2026-11-16' }],
        fixedExpenses: [fixed('agua', 200_000, 'NEEDS', 20)],
      }),
    );

    expect(result.isCurrentMonth).toBe(false);
    expect(result.isPastMonth).toBe(true);
    expect(result.daysInMonth).toBe(30);
    expect(result.daysElapsed).toBe(30);
    expect(result.daysRemaining).toBe(0);
    expect(result.cycle).toEqual({
      start: '2026-11-01',
      end: '2026-11-30',
      index: 0,
      count: 1,
      daysLeft: 0,
    });

    const needs = result.buckets.NEEDS;
    expect(needs.spentCents).toBe(2_000_000);
    expect(needs.committedCents).toBe(200_000);
    expect(needs.pctUsed).toBe(91.67);
    expect(needs.projectedCents).toBe(2_200_000);
    // Mes cerrado dentro del sobre (91.67 %): cumpliste, no hay alerta de ritmo.
    expect(needs.status).toBe('ON_TRACK');
    expect(needs.safeDailyCents).toBe(0);

    expect(result.buckets.WANTS.pctUsed).toBe(69.44);
    expect(result.buckets.WANTS.status).toBe('ON_TRACK');
    expect(result.buckets.WANTS.safeDailyCents).toBe(0);

    const savings = result.buckets.SAVINGS;
    expect(savings.spentCents).toBe(500_000);
    expect(savings.pctUsed).toBe(52.08);
    expect(savings.status).toBe('WATCH');
    expect(savings.safeDailyCents).toBeNull();

    expect(result.alerts.map((a) => a.code)).toEqual(['SAVINGS_BEHIND']);
    expect(result.alerts[0]!.message).toBe(
      'Vas por detrás de tu meta de ahorro: llevas RD$ 5,000 de RD$ 9,600. Te faltan RD$ 4,600 para completar tu 20 %.',
    );
    expect(result.suggestions).toEqual([
      {
        code: 'SAVINGS_TOPUP',
        bucket: 'SAVINGS',
        message: 'Aparta RD$ 4,600 de tu próximo ingreso para completar tu 20 % de ahorro.',
      },
    ]);
    expect(result.totals).toEqual({
      allocatedCents: 4_800_000,
      spentCents: 3_500_000,
      committedCents: 200_000,
      availableCents: 1_100_000,
      savedCents: 500_000,
      savingsRatePct: 10.42,
    });
    expect(result.health).toBe('AT_RISK');
  });

  it('en un mes cerrado, pasarse de un sobre es OVER aunque el total no supere el ingreso', () => {
    const result = computeBudgetStatus(
      budget({
        month: '2026-11',
        transactions: [
          income(4_800_000, '2026-11-15'),
          expense(1_900_000, '2026-11-05', 'NEEDS'),
          expense(1_600_000, '2026-11-10', 'WANTS'),
        ],
        savingsContributions: [{ amountCents: 960_000, date: '2026-11-16' }],
      }),
    );
    expect(result.buckets.NEEDS.status).toBe('ON_TRACK');
    expect(result.buckets.WANTS.status).toBe('OVER');
    expect(result.alerts.map((a) => a.code)).toEqual(['WANTS_OVER', 'SAVINGS_MET']);
    expect(result.suggestions.map((s) => s.code)).toEqual(['WANTS_COVER', 'WANTS_FROM_SAVINGS']);
    expect(result.health).toBe('AT_RISK');
  });

  it('en meses pasados usa el ingreso recibido como base si difiere del perfil', () => {
    const result = computeBudgetStatus(
      budget({ month: '2026-11', transactions: [income(4_000_000, '2026-11-15')] }),
    );
    expect(result.income).toEqual({
      expectedCents: 4_800_000,
      receivedCents: 4_000_000,
      basisCents: 4_000_000,
    });
    expect(result.buckets.NEEDS.allocatedCents).toBe(2_000_000);
    expect(result.buckets.WANTS.allocatedCents).toBe(1_200_000);
    expect(result.buckets.SAVINGS.allocatedCents).toBe(800_000);
    expect(result.buckets.SAVINGS.status).toBe('WATCH');
  });

  it('un mes pasado con la meta de ahorro cumplida queda en verde', () => {
    const result = computeBudgetStatus(
      budget({
        month: '2026-11',
        transactions: [
          income(4_800_000, '2026-11-15'),
          expense(1_800_000, '2026-11-05', 'NEEDS'),
          expense(1_000_000, '2026-11-10', 'WANTS'),
        ],
        savingsContributions: [{ amountCents: 960_000, date: '2026-11-16' }],
      }),
    );
    expect(result.buckets.NEEDS.status).toBe('ON_TRACK');
    expect(result.buckets.WANTS.status).toBe('ON_TRACK');
    expect(result.buckets.SAVINGS.status).toBe('ON_TRACK');
    expect(result.alerts).toHaveLength(1);
    expect(result.alerts[0]!.message).toBe(
      '¡Cumpliste tu meta de ahorro! Apartaste RD$ 9,600 (20 % de tu ingreso).',
    );
    expect(result.health).toBe('GOOD');
    expect(result.totals.savingsRatePct).toBe(20);
  });

  it('ignora movimientos, fijos y aportes fuera del mes evaluado', () => {
    const result = computeBudgetStatus(
      budget({
        transactions: [
          expense(5_000_000, '2026-11-30', 'WANTS'),
          expense(5_000_000, '2027-01-01', 'NEEDS'),
          expense(100_000, '2026-12-10', 'WANTS'),
        ],
        savingsContributions: [
          { amountCents: 5_000_000, date: '2026-11-30' },
          { amountCents: 5_000_000, date: '2027-01-01' },
        ],
      }),
    );
    expect(result.buckets.WANTS.spentCents).toBe(100_000);
    expect(result.buckets.NEEDS.spentCents).toBe(0);
    expect(result.buckets.SAVINGS.spentCents).toBe(0);
    expect(result.totals.spentCents).toBe(100_000);
  });

  it('un mes futuro se evalúa al inicio, sin gasto diario', () => {
    const result = computeBudgetStatus(budget({ month: '2027-01' }));
    expect(result.isCurrentMonth).toBe(false);
    expect(result.isPastMonth).toBe(false);
    expect(result.daysElapsed).toBe(1);
    expect(result.daysRemaining).toBe(30);
    expect(result.buckets.WANTS.safeDailyCents).toBe(0);
    expect(result.cycle.daysLeft).toBe(0);
  });

  it('valida mes y fecha', () => {
    expect(() => computeBudgetStatus(budget({ month: '2026-13' }))).toThrow('Mes inválido');
    expect(() => computeBudgetStatus(budget({ today: '21/12/2026' }))).toThrow('Fecha inválida');
  });
});
