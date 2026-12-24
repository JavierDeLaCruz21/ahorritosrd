import { describe, expect, it } from 'vitest';
import {
  amountCentsSchema,
  categoryCreateSchema,
  changePasswordSchema,
  contributionCreateSchema,
  fixedExpenseCreateSchema,
  goalCreateSchema,
  isoDateSchema,
  loginSchema,
  monthSchema,
  onboardingCompleteSchema,
  profileUpdateSchema,
  registerSchema,
  reportsQuerySchema,
  ruleSchema,
  transactionCreateSchema,
  transactionListQuerySchema,
  transactionUpdateSchema,
} from '../src/schemas';
import { DEFAULT_RULE } from '../src/rule';

describe('schemas primitivos', () => {
  it('amountCentsSchema acepta solo enteros positivos dentro del límite', () => {
    expect(amountCentsSchema.safeParse(100).success).toBe(true);
    expect(amountCentsSchema.safeParse(0).success).toBe(false);
    expect(amountCentsSchema.safeParse(-5).success).toBe(false);
    expect(amountCentsSchema.safeParse(10.5).success).toBe(false);
    expect(amountCentsSchema.safeParse(1_000_000_000).success).toBe(false);
    expect(amountCentsSchema.safeParse('100').success).toBe(false);
  });

  it('isoDateSchema rechaza fechas inexistentes', () => {
    expect(isoDateSchema.safeParse('2026-12-21').success).toBe(true);
    expect(isoDateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(isoDateSchema.safeParse('21-12-2026').success).toBe(false);
    expect(isoDateSchema.safeParse('2026-2-3').success).toBe(false);
  });

  it('monthSchema valida YYYY-MM', () => {
    expect(monthSchema.safeParse('2026-12').success).toBe(true);
    expect(monthSchema.safeParse('2026-13').success).toBe(false);
    expect(monthSchema.safeParse('2026-1').success).toBe(false);
  });

  it('ruleSchema exige que los porcentajes sumen 100 %', () => {
    expect(ruleSchema.safeParse(DEFAULT_RULE).success).toBe(true);
    expect(ruleSchema.safeParse({ needsBps: 5000, wantsBps: 3000, savingsBps: 1000 }).success).toBe(
      false,
    );
    expect(
      ruleSchema.safeParse({ needsBps: 5000.5, wantsBps: 2999.5, savingsBps: 2000 }).success,
    ).toBe(false);
  });
});

describe('auth', () => {
  it('registerSchema valida nombre, correo y contraseña', () => {
    const ok = registerSchema.parse({
      name: '  Ana Pérez ',
      email: ' Ana@Example.com ',
      password: 'secreto123',
    });
    expect(ok.name).toBe('Ana Pérez');
    expect(ok.email).toBe('Ana@Example.com');
    expect(
      registerSchema.safeParse({ name: 'A', email: 'ana@example.com', password: 'secreto123' })
        .success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ name: 'Ana', email: 'no-es-correo', password: 'secreto123' })
        .success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({ name: 'Ana', email: 'ana@example.com', password: 'corta' })
        .success,
    ).toBe(false);
  });

  it('loginSchema y changePasswordSchema', () => {
    expect(loginSchema.safeParse({ email: 'ana@example.com', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'ana@example.com', password: '' }).success).toBe(false);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'vieja', newPassword: 'nueva12345' })
        .success,
    ).toBe(true);
    expect(
      changePasswordSchema.safeParse({ currentPassword: 'vieja', newPassword: 'corta' }).success,
    ).toBe(false);
  });
});

describe('perfil y onboarding', () => {
  it('profileUpdateSchema acepta campos parciales válidos', () => {
    expect(profileUpdateSchema.safeParse({}).success).toBe(true);
    expect(
      profileUpdateSchema.safeParse({ firstPayDay: 15, frequency: 'SEMIMONTHLY' }).success,
    ).toBe(true);
    expect(profileUpdateSchema.safeParse({ firstPayDay: 29 }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ frequency: 'WEEKLY' }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ ruleMode: 'ADJUSTED' }).success).toBe(true);
  });

  it('onboardingCompleteSchema aplica valores por defecto', () => {
    const parsed = onboardingCompleteSchema.parse({
      profile: {
        monthlyNetIncomeCents: 4_800_000,
        incomeType: 'FIXED',
        frequency: 'SEMIMONTHLY',
        firstPayDay: 15,
        rule: DEFAULT_RULE,
        ruleMode: 'STRICT',
      },
    });
    expect(parsed.fixedExpenses).toEqual([]);
    expect(parsed.goal).toBeUndefined();
    expect(parsed.hasPriorSavings).toBe(false);
  });

  it('onboardingCompleteSchema valida gastos fijos y meta', () => {
    const result = onboardingCompleteSchema.safeParse({
      profile: {
        monthlyNetIncomeCents: 0,
        incomeType: 'FIXED',
        frequency: 'SEMIMONTHLY',
        firstPayDay: 15,
        rule: DEFAULT_RULE,
        ruleMode: 'STRICT',
      },
      fixedExpenses: [{ name: 'X', amountCents: 100, categoryId: 'c1', dueDay: 40 }],
    });
    expect(result.success).toBe(false);
  });

  it('onboardingCompleteSchema exige meta y aporte inicial cuando hay ahorro previo', () => {
    const profile = {
      monthlyNetIncomeCents: 4_800_000,
      incomeType: 'FIXED',
      frequency: 'SEMIMONTHLY',
      firstPayDay: 15,
      rule: DEFAULT_RULE,
      ruleMode: 'STRICT',
    };
    const goal = { name: 'Fondo de emergencia', targetCents: 2_000_000, deadline: null };

    // «Sí» sin meta no es válido.
    expect(onboardingCompleteSchema.safeParse({ profile, hasPriorSavings: true }).success).toBe(
      false,
    );
    expect(
      onboardingCompleteSchema.safeParse({ profile, hasPriorSavings: true, goal: null }).success,
    ).toBe(false);
    // «Sí» con meta pero sin monto de ahorro previo no es válido.
    expect(
      onboardingCompleteSchema.safeParse({ profile, hasPriorSavings: true, goal }).success,
    ).toBe(false);
    // El monto debe ser positivo y no puede superar la meta.
    expect(
      onboardingCompleteSchema.safeParse({
        profile,
        hasPriorSavings: true,
        goal: { ...goal, initialContributionCents: 0 },
      }).success,
    ).toBe(false);
    expect(
      onboardingCompleteSchema.safeParse({
        profile,
        hasPriorSavings: true,
        goal: { ...goal, initialContributionCents: 2_500_000 },
      }).success,
    ).toBe(false);
    // «No» no admite aporte inicial y la meta sigue siendo opcional.
    expect(
      onboardingCompleteSchema.safeParse({
        profile,
        hasPriorSavings: false,
        goal: { ...goal, initialContributionCents: 500_000 },
      }).success,
    ).toBe(false);
    expect(
      onboardingCompleteSchema.safeParse({ profile, hasPriorSavings: false, goal: null }).success,
    ).toBe(true);

    const ok = onboardingCompleteSchema.parse({
      profile,
      hasPriorSavings: true,
      goal: { ...goal, initialContributionCents: 500_000 },
    });
    expect(ok.hasPriorSavings).toBe(true);
    expect(ok.goal?.initialContributionCents).toBe(500_000);
  });
});

describe('categorías, fijos y transacciones', () => {
  it('categoryCreateSchema: gasto requiere bolsillo, ingreso lo prohíbe', () => {
    expect(
      categoryCreateSchema.safeParse({ name: 'Mascota', type: 'EXPENSE', bucket: 'WANTS' }).success,
    ).toBe(true);
    expect(
      categoryCreateSchema.parse({ name: 'Mascota', type: 'EXPENSE', bucket: 'WANTS', icon: 'cat' })
        .icon,
    ).toBe('cat');
    expect(
      categoryCreateSchema.parse({ name: 'Mascota', type: 'EXPENSE', bucket: 'WANTS' }).icon,
    ).toBe('circle');
    const noBucket = categoryCreateSchema.safeParse({ name: 'Mascota', type: 'EXPENSE' });
    expect(noBucket.success).toBe(false);
    const incomeWithBucket = categoryCreateSchema.safeParse({
      name: 'Bono',
      type: 'INCOME',
      bucket: 'NEEDS',
    });
    expect(incomeWithBucket.success).toBe(false);
    expect(categoryCreateSchema.safeParse({ name: 'Bono', type: 'INCOME' }).success).toBe(true);
  });

  it('fixedExpenseCreateSchema', () => {
    const ok = fixedExpenseCreateSchema.parse({
      name: 'Alquiler',
      amountCents: 1_400_000,
      categoryId: 'c1',
      dueDay: 1,
    });
    expect(ok.active).toBe(true);
    expect(
      fixedExpenseCreateSchema.safeParse({
        name: 'Alquiler',
        amountCents: 0,
        categoryId: 'c1',
        dueDay: 1,
      }).success,
    ).toBe(false);
    expect(
      fixedExpenseCreateSchema.safeParse({
        name: 'Alquiler',
        amountCents: 100,
        categoryId: 'c1',
        dueDay: 32,
      }).success,
    ).toBe(false);
  });

  it('transactionCreateSchema y update', () => {
    expect(
      transactionCreateSchema.safeParse({
        type: 'EXPENSE',
        amountCents: 50_000,
        date: '2026-12-21',
        categoryId: 'c1',
      }).success,
    ).toBe(true);
    expect(
      transactionCreateSchema.safeParse({
        type: 'TRANSFER',
        amountCents: 50_000,
        date: '2026-12-21',
        categoryId: 'c1',
      }).success,
    ).toBe(false);
    expect(transactionUpdateSchema.safeParse({ note: null }).success).toBe(true);
    expect(transactionUpdateSchema.safeParse({ amountCents: 0 }).success).toBe(false);
  });

  it('transactionListQuerySchema aplica defaults y convierte números', () => {
    const parsed = transactionListQuerySchema.parse({ month: '2026-12', page: '2', limit: '25' });
    expect(parsed).toMatchObject({ page: 2, limit: 25, month: '2026-12' });
    expect(transactionListQuerySchema.parse({}).page).toBe(1);
    expect(transactionListQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(transactionListQuerySchema.safeParse({ bucket: 'OTHER' }).success).toBe(false);
  });
});

describe('metas y reportes', () => {
  it('goalCreateSchema y contributionCreateSchema', () => {
    const goal = goalCreateSchema.parse({ name: 'Viaje a Punta Cana', targetCents: 3_000_000 });
    expect(goal.icon).toBe('piggy-bank');
    expect(goalCreateSchema.safeParse({ name: 'X', targetCents: 100 }).success).toBe(false);
    expect(
      contributionCreateSchema.safeParse({ amountCents: 10_000, date: '2026-12-21' }).success,
    ).toBe(true);
    expect(
      contributionCreateSchema.safeParse({
        amountCents: 10_000,
        date: '2026-12-21',
        note: 'x'.repeat(161),
      }).success,
    ).toBe(false);
  });

  it('reportsQuerySchema limita el rango de meses', () => {
    expect(reportsQuerySchema.parse({})).toEqual({ months: 6 });
    expect(reportsQuerySchema.parse({ months: '12' }).months).toBe(12);
    expect(reportsQuerySchema.safeParse({ months: '30' }).success).toBe(false);
    expect(reportsQuerySchema.safeParse({ months: '0' }).success).toBe(false);
  });
});
