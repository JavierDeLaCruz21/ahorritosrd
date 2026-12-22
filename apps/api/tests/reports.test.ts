import {
  addMonthsToMonthKey,
  dateInMonthClamped,
  lastMonthKeys,
  monthKeyOf,
  todayInSantoDomingo,
  type ApiErrorBody,
  type ReportResponse,
} from '@ahorritosrd/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestApp,
  contribute,
  createExpense,
  createGoal,
  createIncome,
  createTestApp,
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

const today = (): string => todayInSantoDomingo();
const currentMonth = (): string => monthKeyOf(today());

async function getReport(
  cookie: string,
  query = '',
): Promise<{ statusCode: number; body: ReportResponse & ApiErrorBody }> {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/reports/monthly${query ? `?${query}` : ''}`,
    ...auth(cookie),
  });
  return { statusCode: res.statusCode, body: res.json() };
}

describe('GET /api/v1/reports/monthly', () => {
  it('exige sesión y valida los parámetros', async () => {
    const anonymous = await ctx.app.inject({ method: 'GET', url: '/api/v1/reports/monthly' });
    expect(anonymous.statusCode).toBe(401);

    const user = await registerUser(ctx.app);
    for (const query of [
      'months=0',
      'months=25',
      'months=abc',
      'endMonth=2026-13',
      'endMonth=2026-00',
    ]) {
      const res = await getReport(user.cookie, query);
      expect(res.statusCode).toBe(400);
      expect((res.body as unknown as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('por defecto devuelve los últimos 6 meses terminando en el mes en curso, en orden cronológico', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 5_000_000 });

    const res = await getReport(user.cookie);
    expect(res.statusCode).toBe(200);
    expect(res.body.months.map((m) => m.month)).toEqual(lastMonthKeys(currentMonth(), 6));
    expect(res.body.months).toHaveLength(6);
    expect(res.body.months[5]!.month).toBe(currentMonth());
    const expectedBasis = 5_000_000;
    for (const month of res.body.months) {
      expect(month.basisCents).toBe(expectedBasis);
      expect(month.buckets.NEEDS.allocatedCents).toBe(2_500_000);
      expect(month.buckets.WANTS.allocatedCents).toBe(1_500_000);
      expect(month.buckets.SAVINGS.allocatedCents).toBe(1_000_000);
    }
  });

  it('calcula cada mes con el motor 50/30/20: base, sobres, ahorro, tasa y salud', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, {
      incomeCents: 5_000_000,
      fixed: [{ name: 'Alquiler', amountCents: 1_200_000, categoryName: 'Alquiler', dueDay: 1 }],
    });
    const current = currentMonth();
    const threeAgo = addMonthsToMonthKey(current, -3);
    const twoAgo = addMonthsToMonthKey(current, -2);
    const oneAgo = addMonthsToMonthKey(current, -1);

    // Hace 6 meses: sin movimientos (solo el fijo pendiente de Necesidades).

    // Hace 3 meses: ingreso menor al del perfil, 1,600,000 en Deseos → sobre excedido.
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 4_000_000,
      date: dateInMonthClamped(threeAgo, 15),
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 1_600_000,
      date: dateInMonthClamped(threeAgo, 20),
    });

    // Hace 1 mes: mes redondo con ahorro parcial.
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_500_000,
      date: dateInMonthClamped(oneAgo, 15),
    });
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_500_000,
      date: dateInMonthClamped(oneAgo, 28),
    });
    const alquiler = (await getFixedExpenses(ctx.app, user.cookie)).find(
      (f) => f.name === 'Alquiler',
    )!;
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: 1_200_000,
      date: dateInMonthClamped(oneAgo, 1),
      fixedExpenseId: alquiler.id,
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 300_000,
      date: dateInMonthClamped(oneAgo, 4),
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 400_000,
      date: dateInMonthClamped(oneAgo, 8),
    });
    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Fondo de emergencia',
      targetCents: 9_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 500_000,
      date: dateInMonthClamped(oneAgo, 16),
    });

    const res = await getReport(user.cookie, `months=6&endMonth=${oneAgo}`);
    expect(res.statusCode).toBe(200);
    const months = res.body.months;
    expect(months.map((m) => m.month)).toEqual([
      addMonthsToMonthKey(current, -6),
      addMonthsToMonthKey(current, -5),
      addMonthsToMonthKey(current, -4),
      threeAgo,
      twoAgo,
      oneAgo,
    ]);

    // Hace 6 meses: sin ingresos → base del perfil; fijo pendiente comprometido; ahorro en 0.
    expect(months[0]).toEqual({
      month: addMonthsToMonthKey(current, -6),
      incomeReceivedCents: 0,
      basisCents: 5_000_000,
      buckets: {
        NEEDS: {
          allocatedCents: 2_500_000,
          spentCents: 0,
          committedCents: 1_200_000,
          pctUsed: 48,
          status: 'ON_TRACK',
        },
        WANTS: {
          allocatedCents: 1_500_000,
          spentCents: 0,
          committedCents: 0,
          pctUsed: 0,
          status: 'ON_TRACK',
        },
        SAVINGS: {
          allocatedCents: 1_000_000,
          spentCents: 0,
          committedCents: 0,
          pctUsed: 0,
          status: 'WATCH',
        },
      },
      savedCents: 0,
      savingsRatePct: 0,
      health: 'AT_RISK',
    });

    // Hace 3 meses: base = ingreso recibido (4,000,000); Deseos excedido.
    expect(months[3]).toEqual({
      month: threeAgo,
      incomeReceivedCents: 4_000_000,
      basisCents: 4_000_000,
      buckets: {
        NEEDS: {
          allocatedCents: 2_000_000,
          spentCents: 0,
          committedCents: 1_200_000,
          pctUsed: 60,
          status: 'ON_TRACK',
        },
        WANTS: {
          allocatedCents: 1_200_000,
          spentCents: 1_600_000,
          committedCents: 0,
          pctUsed: 133.33,
          status: 'OVER',
        },
        SAVINGS: {
          allocatedCents: 800_000,
          spentCents: 0,
          committedCents: 0,
          pctUsed: 0,
          status: 'WATCH',
        },
      },
      savedCents: 0,
      savingsRatePct: 0,
      health: 'AT_RISK',
    });

    // Hace 2 meses: sin ingresos ni gastos; el fijo sigue pendiente.
    expect(months[4]).toEqual({
      month: twoAgo,
      incomeReceivedCents: 0,
      basisCents: 5_000_000,
      buckets: {
        NEEDS: {
          allocatedCents: 2_500_000,
          spentCents: 0,
          committedCents: 1_200_000,
          pctUsed: 48,
          status: 'ON_TRACK',
        },
        WANTS: {
          allocatedCents: 1_500_000,
          spentCents: 0,
          committedCents: 0,
          pctUsed: 0,
          status: 'ON_TRACK',
        },
        SAVINGS: {
          allocatedCents: 1_000_000,
          spentCents: 0,
          committedCents: 0,
          pctUsed: 0,
          status: 'WATCH',
        },
      },
      savedCents: 0,
      savingsRatePct: 0,
      health: 'AT_RISK',
    });

    // Hace 1 mes: alquiler pagado (sin compromiso), ahorro parcial del 10 %.
    expect(months[5]).toEqual({
      month: oneAgo,
      incomeReceivedCents: 5_000_000,
      basisCents: 5_000_000,
      buckets: {
        NEEDS: {
          allocatedCents: 2_500_000,
          spentCents: 1_500_000,
          committedCents: 0,
          pctUsed: 60,
          status: 'ON_TRACK',
        },
        WANTS: {
          allocatedCents: 1_500_000,
          spentCents: 400_000,
          committedCents: 0,
          pctUsed: 26.67,
          status: 'ON_TRACK',
        },
        SAVINGS: {
          allocatedCents: 1_000_000,
          spentCents: 500_000,
          committedCents: 0,
          pctUsed: 50,
          status: 'WATCH',
        },
      },
      savedCents: 500_000,
      savingsRatePct: 10,
      health: 'AT_RISK',
    });
  });

  it('un mes cerrado con los tres sobres cumplidos (ahorrando el 20 %) tiene salud GOOD', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 5_000_000 });
    const target = addMonthsToMonthKey(currentMonth(), -1);

    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_000_000,
      date: dateInMonthClamped(target, 15),
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 800_000,
      date: dateInMonthClamped(target, 3),
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 500_000,
      date: dateInMonthClamped(target, 5),
    });
    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Fondo de emergencia',
      targetCents: 9_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 400_000,
      date: dateInMonthClamped(target, 16),
    });

    const res = await getReport(user.cookie, `months=2&endMonth=${target}`);
    expect(res.body.months.map((m) => m.month)).toEqual([addMonthsToMonthKey(target, -1), target]);
    const month = res.body.months[1]!;
    // Base 2,000,000: 1,000,000 / 600,000 / 400,000.
    expect(month.buckets.NEEDS).toEqual({
      allocatedCents: 1_000_000,
      spentCents: 800_000,
      committedCents: 0,
      pctUsed: 80,
      status: 'ON_TRACK',
    });
    expect(month.buckets.WANTS).toEqual({
      allocatedCents: 600_000,
      spentCents: 500_000,
      committedCents: 0,
      pctUsed: 83.33,
      status: 'ON_TRACK',
    });
    expect(month.buckets.SAVINGS).toEqual({
      allocatedCents: 400_000,
      spentCents: 400_000,
      committedCents: 0,
      pctUsed: 100,
      status: 'ON_TRACK',
    });
    expect(month).toMatchObject({ savedCents: 400_000, savingsRatePct: 20, health: 'GOOD' });
  });

  it('aísla la información entre usuarios', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    await onboardUser(ctx.app, ana.cookie, { incomeCents: 5_000_000 });
    await onboardUser(ctx.app, beto.cookie, { incomeCents: 3_000_000 });
    await createIncome(ctx.app, ana.cookie, {
      categoryName: 'Salario',
      amountCents: 9_000_000,
      date: today(),
    });
    await createExpense(ctx.app, ana.cookie, {
      categoryName: 'Supermercado',
      amountCents: 700_000,
      date: today(),
    });

    const betoReport = await getReport(beto.cookie, 'months=1');
    expect(betoReport.statusCode).toBe(200);
    const month = betoReport.body.months[0]!;
    expect(month.basisCents).toBe(3_000_000);
    expect(month.incomeReceivedCents).toBe(0);
    expect(month.buckets.NEEDS.spentCents).toBe(0);
    expect(month.buckets.WANTS.spentCents).toBe(0);
    expect(month.savedCents).toBe(0);
  });
});
