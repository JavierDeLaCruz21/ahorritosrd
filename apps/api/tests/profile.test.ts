import {
  DEFAULT_RULE,
  todayInSantoDomingo,
  type ApiErrorBody,
  type BudgetStatusResponse,
  type FixedExpenseDTO,
  type GoalDTO,
  type SessionResponse,
} from '@ahorritosrd/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  categoryByName,
  closeTestApp,
  createTestApp,
  getCategories,
  getFixedExpenses,
  onboardUser,
  registerUser,
  resetDatabase,
  type TestContext,
} from './helpers';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await closeTestApp(ctx);
});

beforeEach(async () => {
  await resetDatabase(ctx.prisma);
});

describe('perfil', () => {
  it('exige sesión', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/api/v1/profile' })).statusCode).toBe(401);
    expect(
      (await ctx.app.inject({ method: 'PATCH', url: '/api/v1/profile', payload: { name: 'X Y' } }))
        .statusCode,
    ).toBe(401);
  });

  it('PATCH /profile actualiza nombre, ingreso, frecuencia y regla', async () => {
    const user = await registerUser(ctx.app);

    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/v1/profile',
      payload: {
        name: 'Ana María Pérez',
        monthlyNetIncomeCents: 5_200_000,
        incomeType: 'VARIABLE',
        frequency: 'MONTHLY',
        firstPayDay: 28,
      },
      ...auth(user.cookie),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as SessionResponse;
    expect(body.user.name).toBe('Ana María Pérez');
    expect(body.profile).toMatchObject({
      monthlyNetIncomeCents: 5_200_000,
      incomeType: 'VARIABLE',
      frequency: 'MONTHLY',
      firstPayDay: 28,
      rule: DEFAULT_RULE,
      ruleMode: 'STRICT',
    });

    const profile = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/profile',
      ...auth(user.cookie),
    });
    expect(profile.json()).toEqual(body);
  });

  it('deriva ruleMode según la regla: 50/30/20 estricta vs. regla ajustada', async () => {
    const user = await registerUser(ctx.app);

    const adjusted = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/v1/profile',
      payload: { rule: { needsBps: 5500, wantsBps: 2500, savingsBps: 2000 } },
      ...auth(user.cookie),
    });
    expect(adjusted.statusCode).toBe(200);
    expect((adjusted.json() as SessionResponse).profile).toMatchObject({
      rule: { needsBps: 5500, wantsBps: 2500, savingsBps: 2000 },
      ruleMode: 'ADJUSTED',
    });

    const strict = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/v1/profile',
      payload: { rule: DEFAULT_RULE },
      ...auth(user.cookie),
    });
    expect((strict.json() as SessionResponse).profile.ruleMode).toBe('STRICT');
  });

  it('rechaza reglas que no suman 100 % y valores fuera de rango', async () => {
    const user = await registerUser(ctx.app);
    const invalidPayloads = [
      { rule: { needsBps: 5000, wantsBps: 3000, savingsBps: 1000 } },
      { firstPayDay: 29 },
      { firstPayDay: 0 },
      { monthlyNetIncomeCents: 0 },
      { monthlyNetIncomeCents: 10.5 },
      { frequency: 'WEEKLY' },
    ];
    for (const payload of invalidPayloads) {
      const res = await ctx.app.inject({
        method: 'PATCH',
        url: '/api/v1/profile',
        payload,
        ...auth(user.cookie),
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
  });
});

describe('POST /api/v1/onboarding/complete', () => {
  it('guarda el perfil, los gastos fijos y la primera meta', async () => {
    const user = await registerUser(ctx.app, { name: 'Ana' });
    const categories = await getCategories(ctx.app, user.cookie);

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: {
          name: 'Ana Pérez',
          monthlyNetIncomeCents: 4_800_000,
          incomeType: 'FIXED',
          frequency: 'SEMIMONTHLY',
          firstPayDay: 15,
          rule: { needsBps: 5500, wantsBps: 2500, savingsBps: 2000 },
          ruleMode: 'ADJUSTED',
        },
        fixedExpenses: [
          {
            name: 'Alquiler',
            amountCents: 1_400_000,
            categoryId: categoryByName(categories, 'Alquiler').id,
            dueDay: 1,
          },
          {
            name: 'Internet',
            amountCents: 200_000,
            categoryId: categoryByName(categories, 'Servicios del hogar').id,
            dueDay: 20,
          },
        ],
        goal: { name: 'Fondo de emergencia', targetCents: 4_200_000, deadline: null },
      },
      ...auth(user.cookie),
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as SessionResponse;
    expect(body.user.name).toBe('Ana Pérez');
    expect(body.profile).toMatchObject({
      monthlyNetIncomeCents: 4_800_000,
      frequency: 'SEMIMONTHLY',
      firstPayDay: 15,
      rule: { needsBps: 5500, wantsBps: 2500, savingsBps: 2000 },
      ruleMode: 'ADJUSTED',
      onboardingCompleted: true,
    });

    const fixed: FixedExpenseDTO[] = await getFixedExpenses(ctx.app, user.cookie);
    expect(fixed).toHaveLength(2);
    expect(fixed.find((f) => f.name === 'Alquiler')).toMatchObject({
      amountCents: 1_400_000,
      dueDay: 1,
      active: true,
      category: { name: 'Alquiler', bucket: 'NEEDS' },
    });
    expect(fixed.find((f) => f.name === 'Internet')?.category.bucket).toBe('NEEDS');

    const goalsRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/goals',
      ...auth(user.cookie),
    });
    const goals = goalsRes.json() as {
      name: string;
      icon: string;
      targetCents: number;
      status: string;
      deadline: string | null;
    }[];
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({
      name: 'Fondo de emergencia',
      icon: 'life-buoy',
      targetCents: 4_200_000,
      status: 'ACTIVE',
      deadline: null,
    });
  });

  it('registra el ahorro previo como aporte inicial de una meta obligatoria', async () => {
    const user = await registerUser(ctx.app);

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: {
          monthlyNetIncomeCents: 4_800_000,
          incomeType: 'FIXED',
          frequency: 'SEMIMONTHLY',
          firstPayDay: 15,
          rule: DEFAULT_RULE,
          ruleMode: 'STRICT',
        },
        hasPriorSavings: true,
        goal: {
          name: 'Fondo de emergencia',
          targetCents: 2_000_000,
          deadline: null,
          initialContributionCents: 600_000,
        },
      },
      ...auth(user.cookie),
    });
    expect(res.statusCode).toBe(200);
    expect((res.json() as SessionResponse).profile.onboardingCompleted).toBe(true);

    const goalsRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/goals',
      ...auth(user.cookie),
    });
    expect(goalsRes.statusCode).toBe(200);
    const goals = goalsRes.json() as GoalDTO[];
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({
      name: 'Fondo de emergencia',
      icon: 'life-buoy',
      targetCents: 2_000_000,
      status: 'ACTIVE',
      savedCents: 600_000,
      remainingCents: 1_400_000,
      pct: 30,
      contributedThisMonthCents: 0,
    });
    expect(goals[0]!.contributions).toHaveLength(1);
    expect(goals[0]!.contributions[0]).toMatchObject({
      amountCents: 600_000,
      date: todayInSantoDomingo(),
      note: 'Ahorro previo al registrarte',
      isInitial: true,
    });

    // El ahorro previo suma a la meta, pero no es ahorro de este mes.
    const budgetRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/budget/status',
      ...auth(user.cookie),
    });
    expect(budgetRes.statusCode).toBe(200);
    const budget = budgetRes.json() as BudgetStatusResponse;
    expect(budget.status.buckets.SAVINGS.spentCents).toBe(0);
    expect(budget.goals[0]).toMatchObject({
      savedCents: 600_000,
      contributedThisMonthCents: 0,
    });
  });

  it('completa la meta al instante si el ahorro previo cubre el objetivo', async () => {
    const user = await registerUser(ctx.app);
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: {
          monthlyNetIncomeCents: 4_800_000,
          incomeType: 'FIXED',
          frequency: 'SEMIMONTHLY',
          firstPayDay: 15,
          rule: DEFAULT_RULE,
          ruleMode: 'STRICT',
        },
        hasPriorSavings: true,
        goal: {
          name: 'Colchón',
          targetCents: 600_000,
          initialContributionCents: 600_000,
        },
      },
      ...auth(user.cookie),
    });
    expect(res.statusCode).toBe(200);

    const goalsRes = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/goals',
      ...auth(user.cookie),
    });
    const goals = goalsRes.json() as GoalDTO[];
    expect(goals[0]).toMatchObject({
      status: 'COMPLETED',
      savedCents: 600_000,
      remainingCents: 0,
      pct: 100,
      suggestedMonthlyCents: null,
      contributedThisMonthCents: 0,
    });
    expect(goals[0]!.contributions[0]).toMatchObject({ isInitial: true });
  });

  it('rechaza un ahorro previo sin meta o sin monto y no deja datos a medias', async () => {
    const user = await registerUser(ctx.app);
    const profile = {
      monthlyNetIncomeCents: 4_800_000,
      incomeType: 'FIXED',
      frequency: 'SEMIMONTHLY',
      firstPayDay: 15,
      rule: DEFAULT_RULE,
      ruleMode: 'STRICT',
    };
    const invalidPayloads: Record<string, unknown>[] = [
      { profile, hasPriorSavings: true },
      { profile, hasPriorSavings: true, goal: null },
      {
        profile,
        hasPriorSavings: true,
        goal: { name: 'Meta', targetCents: 500_000 },
      },
      {
        profile,
        hasPriorSavings: true,
        goal: { name: 'Meta', targetCents: 500_000, initialContributionCents: 600_000 },
      },
      {
        profile,
        hasPriorSavings: false,
        goal: { name: 'Meta', targetCents: 500_000, initialContributionCents: 100_000 },
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/onboarding/complete',
        payload,
        ...auth(user.cookie),
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
    }

    expect(await ctx.prisma.goal.count()).toBe(0);
    expect(await ctx.prisma.goalContribution.count()).toBe(0);
    const stored = await ctx.prisma.profile.findUniqueOrThrow({
      where: { userId: user.userId },
    });
    expect(stored.onboardingCompleted).toBe(false);

    // Cambiar a «No tengo ahorro previo» permite continuar sin meta.
    const noSavings = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: { profile, hasPriorSavings: false, goal: null },
      ...auth(user.cookie),
    });
    expect(noSavings.statusCode).toBe(200);
    expect(await ctx.prisma.goal.count()).toBe(0);
    expect(await ctx.prisma.goalContribution.count()).toBe(0);
  });

  it('rechaza gastos fijos con categorías de ingreso o de otra persona', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    const anaCategories = await getCategories(ctx.app, ana.cookie);
    const betoCasa = categoryByName(await getCategories(ctx.app, beto.cookie), 'Alquiler');

    const baseProfile = {
      monthlyNetIncomeCents: 4_800_000,
      incomeType: 'FIXED',
      frequency: 'SEMIMONTHLY',
      firstPayDay: 15,
      rule: DEFAULT_RULE,
      ruleMode: 'STRICT',
    };

    const incomeCategory = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: baseProfile,
        fixedExpenses: [
          {
            name: 'Salario raro',
            amountCents: 100_000,
            categoryId: categoryByName(anaCategories, 'Salario').id,
            dueDay: 1,
          },
        ],
      },
      ...auth(ana.cookie),
    });
    expect(incomeCategory.statusCode).toBe(400);
    expect((incomeCategory.json() as ApiErrorBody).error.code).toBe('INVALID_CATEGORY');

    const foreignCategory = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: baseProfile,
        fixedExpenses: [
          { name: 'Alquiler', amountCents: 100_000, categoryId: betoCasa.id, dueDay: 1 },
        ],
      },
      ...auth(ana.cookie),
    });
    expect(foreignCategory.statusCode).toBe(400);
    expect((foreignCategory.json() as ApiErrorBody).error.code).toBe('INVALID_CATEGORY');

    // Nada quedó a medias: ni perfil completado, ni gastos fijos.
    expect(await ctx.prisma.fixedExpense.count()).toBe(0);
    const profile = await ctx.prisma.profile.findUniqueOrThrow({ where: { userId: ana.userId } });
    expect(profile.onboardingCompleted).toBe(false);
  });

  it('valida el cuerpo y exige sesión', async () => {
    const anonymous = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {},
    });
    expect(anonymous.statusCode).toBe(401);

    const user = await registerUser(ctx.app);
    const bad = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/onboarding/complete',
      payload: {
        profile: {
          monthlyNetIncomeCents: 0,
          incomeType: 'FIXED',
          frequency: 'SEMIMONTHLY',
          firstPayDay: 15,
          rule: DEFAULT_RULE,
          ruleMode: 'STRICT',
        },
      },
      ...auth(user.cookie),
    });
    expect(bad.statusCode).toBe(400);
    expect((bad.json() as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

// Prueba de humo del helper de onboarding (también usado por otros archivos de prueba).
describe('helper onboardUser', () => {
  it('deja el perfil completado con la regla indicada', async () => {
    const user = await registerUser(ctx.app);
    const session = await onboardUser(ctx.app, user.cookie, { incomeCents: 4_000_000 });
    expect(session.profile.onboardingCompleted).toBe(true);
    expect(session.profile.monthlyNetIncomeCents).toBe(4_000_000);
    expect(session.profile.rule).toEqual(DEFAULT_RULE);
  });
});
