import {
  addMonthsToMonthKey,
  dateInMonthClamped,
  daysInMonth,
  monthKeyOf,
  parseISODate,
  parseMonthKey,
  todayInSantoDomingo,
  type ApiErrorBody,
  type BudgetStatusResponse,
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

async function getStatus(
  cookie: string,
  month?: string,
): Promise<{ statusCode: number; body: BudgetStatusResponse & ApiErrorBody }> {
  const res = await ctx.app.inject({
    method: 'GET',
    url: `/api/v1/budget/status${month ? `?month=${month}` : ''}`,
    ...auth(cookie),
  });
  return { statusCode: res.statusCode, body: res.json() };
}

const FIXED = [
  { name: 'Alquiler', amountCents: 1_200_000, categoryName: 'Alquiler', dueDay: 1 },
  { name: 'Streaming', amountCents: 80_000, categoryName: 'Streaming y suscripciones', dueDay: 5 },
];

describe('GET /api/v1/budget/status — autorización y validación', () => {
  it('exige sesión y valida el parámetro month', async () => {
    const anonymous = await ctx.app.inject({ method: 'GET', url: '/api/v1/budget/status' });
    expect(anonymous.statusCode).toBe(401);

    const user = await registerUser(ctx.app);
    const invalid = await getStatus(user.cookie, '2026-13');
    expect(invalid.statusCode).toBe(400);
    expect((invalid.body as unknown as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/v1/budget/status — mes cerrado (determinista)', () => {
  it('calcula sobres, pendientes, ahorro, alertas, categorías, fijos y metas de un mes pasado', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 5_000_000, fixed: FIXED });
    const target = addMonthsToMonthKey(currentMonth(), -2);

    // Ingresos: dos quincenas que suman RD$50,000.
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_500_000,
      date: dateInMonthClamped(target, 15),
    });
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_500_000,
      date: dateInMonthClamped(target, 28),
    });

    const fixed = await getFixedExpenses(ctx.app, user.cookie, target);
    const alquiler = fixed.find((f) => f.name === 'Alquiler')!;
    const streaming = fixed.find((f) => f.name === 'Streaming')!;

    // Se paga el alquiler (fijo de Necesidades) pero no el streaming (fijo de Deudas).
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: 1_200_000,
      date: dateInMonthClamped(target, 1),
      fixedExpenseId: alquiler.id,
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 600_000,
      date: dateInMonthClamped(target, 4),
      note: 'Comida',
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 500_000,
      date: dateInMonthClamped(target, 8),
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Ocio y entretenimiento',
      amountCents: 300_000,
      date: dateInMonthClamped(target, 12),
    });

    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Fondo de emergencia',
      targetCents: 10_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 700_000,
      date: dateInMonthClamped(target, 16),
      note: 'Aporte',
    });

    const res = await getStatus(user.cookie, target);
    expect(res.statusCode).toBe(200);
    const { status, goals, byCategory, fixedExpenses } = res.body;

    expect(status).toMatchObject({
      month: target,
      today: today(),
      isCurrentMonth: false,
      isPastMonth: true,
      daysRemaining: 0,
      cycle: {
        start: dateInMonthClamped(target, 1),
        end: dateInMonthClamped(
          target,
          daysInMonth(parseMonthKey(target).year, parseMonthKey(target).month),
        ),
        index: 0,
        count: 1,
        daysLeft: 0,
      },
      income: { expectedCents: 5_000_000, receivedCents: 5_000_000, basisCents: 5_000_000 },
      rule: { needsBps: 5000, wantsBps: 3000, savingsBps: 2000 },
    });

    // Necesidades: 50 % = 2,500,000; gastado 1,800,000; sin fijos pendientes.
    expect(status.buckets.NEEDS).toEqual({
      bucket: 'NEEDS',
      shareBps: 5000,
      allocatedCents: 2_500_000,
      spentCents: 1_800_000,
      committedCents: 0,
      availableCents: 700_000,
      pctUsed: 72,
      projectedCents: 1_800_000,
      projectedPct: 72,
      safeDailyCents: 0,
      status: 'ON_TRACK',
    });

    // Deudas: 30 % = 1,500,000; gastado 800,000 + comprometido 80,000 (streaming pendiente).
    expect(status.buckets.WANTS).toEqual({
      bucket: 'WANTS',
      shareBps: 3000,
      allocatedCents: 1_500_000,
      spentCents: 800_000,
      committedCents: 80_000,
      availableCents: 620_000,
      pctUsed: 58.67,
      projectedCents: 880_000,
      projectedPct: 58.67,
      safeDailyCents: 0,
      status: 'ON_TRACK',
    });

    // Ahorro: 20 % = 1,000,000; aportes 700,000 → por detrás en un mes cerrado.
    expect(status.buckets.SAVINGS).toEqual({
      bucket: 'SAVINGS',
      shareBps: 2000,
      allocatedCents: 1_000_000,
      spentCents: 700_000,
      committedCents: 0,
      availableCents: 300_000,
      pctUsed: 70,
      projectedCents: 700_000,
      projectedPct: 70,
      safeDailyCents: null,
      status: 'WATCH',
    });

    expect(status.totals).toEqual({
      allocatedCents: 5_000_000,
      spentCents: 3_300_000,
      committedCents: 80_000,
      availableCents: 1_620_000,
      savedCents: 700_000,
      savingsRatePct: 14,
    });
    expect(status.health).toBe('AT_RISK');

    expect(status.alerts.map((a) => a.code)).toEqual(['SAVINGS_BEHIND']);
    expect(status.alerts[0]).toMatchObject({ severity: 'warning', bucket: 'SAVINGS' });
    expect(status.alerts[0]!.message).toBe(
      'Vas por detrás de tu meta de ahorro: llevas RD$ 7,000 de RD$ 10,000. Te faltan RD$ 3,000 para completar tu 20 %.',
    );

    expect(status.suggestions.map((s) => s.code)).toEqual(['SAVINGS_TOPUP']);
    expect(status.suggestions[0]!.message).toBe(
      'Aparta RD$ 3,000 de tu próximo ingreso para completar tu 20 % de ahorro.',
    );

    // Gasto por categoría, de mayor a menor.
    expect(byCategory).toEqual([
      {
        categoryId: alquiler.categoryId,
        name: 'Alquiler',
        icon: 'home',
        bucket: 'NEEDS',
        spentCents: 1_200_000,
        count: 1,
      },
      {
        categoryId: byCategory[1]!.categoryId,
        name: 'Supermercado',
        icon: 'shopping-cart',
        bucket: 'NEEDS',
        spentCents: 600_000,
        count: 1,
      },
      {
        categoryId: byCategory[2]!.categoryId,
        name: 'Delivery y restaurantes',
        icon: 'utensils',
        bucket: 'WANTS',
        spentCents: 500_000,
        count: 1,
      },
      {
        categoryId: byCategory[3]!.categoryId,
        name: 'Ocio y entretenimiento',
        icon: 'ticket',
        bucket: 'WANTS',
        spentCents: 300_000,
        count: 1,
      },
    ]);
    const payment = await ctx.prisma.transaction.findFirstOrThrow({
      where: { fixedExpenseId: alquiler.id },
    });
    expect(byCategory[0]!.categoryId).toBe(alquiler.categoryId);

    // Gastos fijos: estado de pago del mes consultado.
    expect(fixedExpenses.map((f) => f.name)).toEqual(['Alquiler', 'Streaming']);
    expect(fixedExpenses[0]).toMatchObject({
      id: alquiler.id,
      paidThisMonth: true,
      paidTransactionId: payment.id,
      paidDate: dateInMonthClamped(target, 1),
      active: true,
    });
    expect(fixedExpenses[1]).toMatchObject({
      id: streaming.id,
      paidThisMonth: false,
      paidTransactionId: null,
      paidDate: null,
    });

    // Metas: el aporte del mes consultado se refleja.
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({
      id: goal.id,
      name: 'Fondo de emergencia',
      savedCents: 700_000,
      remainingCents: 9_300_000,
      pct: 7,
      contributedThisMonthCents: 700_000,
      status: 'ACTIVE',
    });
  });

  it('un gasto con categoría reclasificada conserva el bolsillo con el que se registró', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const target = addMonthsToMonthKey(currentMonth(), -1);

    // "Viajes" es de Deudas al registrar el gasto.
    const trip = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Viajes',
      amountCents: 400_000,
      date: dateInMonthClamped(target, 10),
    });
    // Luego la categoría pasa a Necesidades.
    const categories = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/categories',
      ...auth(user.cookie),
    });
    const viajes = (categories.json() as { id: string; name: string }[]).find(
      (c) => c.name === 'Viajes',
    )!;
    await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/categories/${viajes.id}`,
      payload: { bucket: 'NEEDS' },
      ...auth(user.cookie),
    });

    const res = await getStatus(user.cookie, target);
    expect(res.body.status.buckets.WANTS.spentCents).toBe(400_000);
    expect(res.body.status.buckets.NEEDS.spentCents).toBe(0);
    expect(res.body.byCategory).toEqual([
      expect.objectContaining({
        categoryId: trip.categoryId,
        bucket: 'WANTS',
        spentCents: 400_000,
      }),
    ]);
  });
});

describe('GET /api/v1/budget/status — mes en curso', () => {
  it('reserva los gastos fijos pendientes y no marca el ahorro como atrasado si aún no hay ingresos', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 5_000_000, fixed: FIXED });

    const res = await getStatus(user.cookie);
    expect(res.statusCode).toBe(200);
    const { status } = res.body;
    const current = currentMonth();
    const todayDate = today();
    const { day } = parseISODate(todayDate);
    const dim = daysInMonth(parseMonthKey(current).year, parseMonthKey(current).month);
    const daysLeftInMonth = dim - day + 1;

    expect(status.month).toBe(current);
    expect(status.today).toBe(todayDate);
    expect(status.isCurrentMonth).toBe(true);
    expect(status.isPastMonth).toBe(false);
    expect(status.daysInMonth).toBe(dim);
    expect(status.daysElapsed).toBe(day);
    expect(status.daysRemaining).toBe(daysLeftInMonth - 1);
    expect(status.income).toEqual({
      expectedCents: 5_000_000,
      receivedCents: 0,
      basisCents: 5_000_000,
    });

    // Ciclo quincenal con primer pago el día 15.
    if (day <= 15) {
      expect(status.cycle).toEqual({
        start: `${current}-01`,
        end: `${current}-15`,
        index: 0,
        count: 2,
        daysLeft: 15 - day + 1,
      });
    } else {
      expect(status.cycle).toEqual({
        start: `${current}-16`,
        end: `${current}-${String(dim).padStart(2, '0')}`,
        index: 1,
        count: 2,
        daysLeft: dim - day + 1,
      });
    }

    // Fijos pendientes → comprometidos en su sobre; el gasto diario seguro los descuenta.
    expect(status.buckets.NEEDS).toMatchObject({
      allocatedCents: 2_500_000,
      spentCents: 0,
      committedCents: 1_200_000,
      availableCents: 1_300_000,
      pctUsed: 48,
      status: 'ON_TRACK',
      safeDailyCents: Math.floor(1_300_000 / daysLeftInMonth),
    });
    expect(status.buckets.WANTS).toMatchObject({
      allocatedCents: 1_500_000,
      spentCents: 0,
      committedCents: 80_000,
      availableCents: 1_420_000,
      pctUsed: 5.33,
      status: 'ON_TRACK',
      safeDailyCents: Math.floor(1_420_000 / daysLeftInMonth),
    });
    // Sin ingresos recibidos no hay nada que apartar todavía: ni WATCH ni recordatorio.
    expect(status.buckets.SAVINGS).toMatchObject({
      allocatedCents: 1_000_000,
      spentCents: 0,
      availableCents: 1_000_000,
      pctUsed: 0,
      status: 'ON_TRACK',
      safeDailyCents: null,
    });
    expect(status.health).toBe('GOOD');
    expect(status.alerts).toEqual([]);
    expect(status.suggestions).toEqual([]);

    // Sin gastos registrados no hay desglose por categoría, pero sí los fijos sin pagar.
    expect(res.body.byCategory).toEqual([]);
    expect(res.body.fixedExpenses).toHaveLength(2);
    expect(res.body.fixedExpenses.every((f) => f.paidThisMonth === false)).toBe(true);
    expect(res.body.goals).toEqual([]);
  });

  it('con ingresos recibidos recuerda apartar el ahorro y lo reconoce cuando se aporta', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 5_000_000, fixed: FIXED });
    const current = currentMonth();

    // Pago del alquiler + primer ingreso quincenal.
    const alquiler = (await getFixedExpenses(ctx.app, user.cookie, current)).find(
      (f) => f.name === 'Alquiler',
    )!;
    const paid = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: 1_200_000,
      date: today(),
      fixedExpenseId: alquiler.id,
    });
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_600_000,
      date: today(),
    });

    const beforeSaving = await getStatus(user.cookie, current);
    expect(beforeSaving.body.status.income).toEqual({
      expectedCents: 5_000_000,
      receivedCents: 2_600_000,
      basisCents: 5_000_000,
    });
    expect(beforeSaving.body.status.buckets.NEEDS).toMatchObject({
      spentCents: 1_200_000,
      committedCents: 0,
      status: 'ON_TRACK',
    });
    // Ahorro: la meta esperada va al ritmo del ingreso recibido (52 % de 1,000,000); con 0 vamos por detrás.
    expect(beforeSaving.body.status.buckets.SAVINGS.status).toBe('WATCH');
    expect(beforeSaving.body.status.alerts.map((a) => a.code)).toEqual(['SAVINGS_BEHIND']);
    expect(beforeSaving.body.status.alerts[0]!.message).toBe(
      'Vas por detrás de tu meta de ahorro: llevas RD$ 0 de RD$ 10,000. Te faltan RD$ 10,000 para completar tu 20 %.',
    );
    expect(beforeSaving.body.status.suggestions.map((s) => s.code)).toEqual(['SAVINGS_TOPUP']);
    expect(beforeSaving.body.status.health).toBe('AT_RISK');
    expect(beforeSaving.body.fixedExpenses.find((f) => f.id === alquiler.id)).toMatchObject({
      paidThisMonth: true,
      paidTransactionId: paid.id,
      paidDate: today(),
    });

    // Aportar el 70 % del sobre de ahorro alcanza para ir al día con el ingreso recibido.
    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Colchón',
      targetCents: 9_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, { amountCents: 700_000, date: today() });

    const afterSaving = await getStatus(user.cookie, current);
    expect(afterSaving.body.status.buckets.SAVINGS).toMatchObject({
      spentCents: 700_000,
      availableCents: 300_000,
      pctUsed: 70,
      status: 'ON_TRACK',
    });
    expect(afterSaving.body.status.alerts.map((a) => a.code)).toEqual(['SAVINGS_PENDING']);
    expect(afterSaving.body.status.alerts[0]!.message).toBe(
      'Aún tienes RD$ 3,000 sin apartar de tu 20 % de ahorro.',
    );
    expect(afterSaving.body.status.suggestions).toEqual([]);
    expect(afterSaving.body.status.health).toBe('GOOD');
    expect(afterSaving.body.byCategory).toEqual([
      expect.objectContaining({
        name: 'Alquiler',
        bucket: 'NEEDS',
        spentCents: 1_200_000,
        count: 1,
      }),
    ]);
    expect(afterSaving.body.goals[0]).toMatchObject({
      id: goal.id,
      savedCents: 700_000,
      contributedThisMonthCents: 700_000,
    });
  });

  it('marca OVER el sobre excedido con alertas y sugerencias de rebalanceo', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 1_000_000 });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 350_000,
      date: today(),
    });

    const res = await getStatus(user.cookie);
    const { status } = res.body;
    expect(status.buckets.WANTS).toMatchObject({
      allocatedCents: 300_000,
      spentCents: 350_000,
      availableCents: -50_000,
      pctUsed: 116.67,
      status: 'OVER',
      safeDailyCents: 0,
    });
    expect(status.buckets.NEEDS).toMatchObject({
      allocatedCents: 500_000,
      spentCents: 0,
      status: 'ON_TRACK',
    });
    expect(status.buckets.SAVINGS).toMatchObject({ allocatedCents: 200_000, status: 'ON_TRACK' });
    expect(status.totals.availableCents).toBe(650_000);
    expect(status.health).toBe('AT_RISK');

    expect(status.alerts.map((a) => a.code)).toEqual(['WANTS_OVER']);
    expect(status.alerts[0]).toMatchObject({ severity: 'danger', bucket: 'WANTS' });
    expect(status.alerts[0]!.message).toBe(
      'Deudas: te pasaste RD$ 500 de tu meta (llevas RD$ 3,500 de RD$ 3,000).',
    );
    expect(status.suggestions.map((s) => s.code)).toEqual(['WANTS_COVER', 'WANTS_FROM_SAVINGS']);
    expect(status.suggestions[1]!.message).toBe(
      'Si cubres el exceso de Deudas con tu ahorro, tu tasa de ahorro bajaría a 15 %.',
    );
  });

  it('si el ingreso recibido supera el del perfil, los sobres se calculan sobre lo recibido', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 4_000_000 });
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 5_000_000,
      date: today(),
    });
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Freelance',
      amountCents: 1_000_000,
      date: today(),
    });

    const res = await getStatus(user.cookie);
    const { status } = res.body;
    expect(status.income).toEqual({
      expectedCents: 4_000_000,
      receivedCents: 6_000_000,
      basisCents: 6_000_000,
    });
    expect(status.buckets.NEEDS.allocatedCents).toBe(3_000_000);
    expect(status.buckets.WANTS.allocatedCents).toBe(1_800_000);
    expect(status.buckets.SAVINGS.allocatedCents).toBe(1_200_000);
    // La meta de ahorro va al ritmo del ingreso (base 6,000,000 = recibido 6,000,000):
    // con 0 ahorrado vamos por detrás y faltan RD$ 12,000.
    expect(status.buckets.SAVINGS.status).toBe('WATCH');
    expect(status.alerts.map((a) => a.code)).toEqual(['SAVINGS_BEHIND']);
    expect(status.alerts[0]!.message).toBe(
      'Vas por detrás de tu meta de ahorro: llevas RD$ 0 de RD$ 12,000. Te faltan RD$ 12,000 para completar tu 20 %.',
    );
    expect(status.suggestions.map((s) => s.code)).toEqual(['SAVINGS_TOPUP']);

    // Al apartar RD$ 10,000 (más del 80 % de la meta) va al día y solo queda el recordatorio.
    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Reserva',
      targetCents: 9_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, { amountCents: 1_000_000, date: today() });
    const after = await getStatus(user.cookie);
    expect(after.body.status.buckets.SAVINGS).toMatchObject({
      spentCents: 1_000_000,
      status: 'ON_TRACK',
    });
    expect(after.body.status.alerts.map((a) => a.code)).toEqual(['SAVINGS_PENDING']);
    expect(after.body.status.alerts[0]!.message).toBe(
      'Aún tienes RD$ 2,000 sin apartar de tu 20 % de ahorro.',
    );
    expect(after.body.status.suggestions).toEqual([]);
  });
});

describe('GET /api/v1/budget/status — reglas ajustadas, ahorro y meses pasados', () => {
  it('aplica una regla ajustada y el ahorro nunca se marca OVER aunque superes la meta', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, {
      incomeCents: 4_000_000,
      rule: { needsBps: 5500, wantsBps: 2500, savingsBps: 2000 },
      ruleMode: 'ADJUSTED',
    });
    const target = addMonthsToMonthKey(currentMonth(), -1);

    const empty = await getStatus(user.cookie, target);
    expect(empty.body.status.rule).toEqual({ needsBps: 5500, wantsBps: 2500, savingsBps: 2000 });
    expect(empty.body.status.income).toEqual({
      expectedCents: 4_000_000,
      receivedCents: 0,
      basisCents: 4_000_000,
    });
    expect(empty.body.status.buckets.NEEDS).toMatchObject({
      shareBps: 5500,
      allocatedCents: 2_200_000,
      safeDailyCents: 0,
    });
    expect(empty.body.status.buckets.WANTS).toMatchObject({
      shareBps: 2500,
      allocatedCents: 1_000_000,
      safeDailyCents: 0,
    });
    expect(empty.body.status.buckets.SAVINGS).toMatchObject({
      shareBps: 2000,
      allocatedCents: 800_000,
      safeDailyCents: null,
      status: 'WATCH',
    });
    expect(empty.body.status.alerts.map((a) => a.code)).toEqual(['SAVINGS_BEHIND']);
    expect(empty.body.status.suggestions.map((s) => s.code)).toEqual(['SAVINGS_TOPUP']);

    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Reserva',
      targetCents: 20_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 900_000,
      date: dateInMonthClamped(target, 10),
    });

    const met = await getStatus(user.cookie, target);
    expect(met.body.status.buckets.SAVINGS).toMatchObject({
      allocatedCents: 800_000,
      spentCents: 900_000,
      availableCents: -100_000,
      pctUsed: 112.5,
      status: 'ON_TRACK',
    });
    expect(met.body.status.totals).toMatchObject({
      savedCents: 900_000,
      savingsRatePct: 22.5,
      availableCents: 3_100_000,
    });
    expect(met.body.status.alerts.map((a) => a.code)).toEqual(['SAVINGS_MET']);
    expect(met.body.status.suggestions).toEqual([]);
    expect(met.body.status.health).toBe('GOOD');
  });

  it('en meses pasados usa el ingreso recibido como base (si lo hubo) y no mezcla otros meses', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, { incomeCents: 4_000_000 });
    const current = currentMonth();
    const threeAgo = addMonthsToMonthKey(current, -3);
    const twoAgo = addMonthsToMonthKey(current, -2);
    const oneAgo = addMonthsToMonthKey(current, -1);

    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 3_000_000,
      date: dateInMonthClamped(threeAgo, 10),
    });
    // twoAgo no tiene ingresos.
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 6_000_000,
      date: dateInMonthClamped(oneAgo, 10),
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 450_000,
      date: dateInMonthClamped(oneAgo, 12),
    });

    const three = await getStatus(user.cookie, threeAgo);
    expect(three.body.status.income).toEqual({
      expectedCents: 4_000_000,
      receivedCents: 3_000_000,
      basisCents: 3_000_000,
    });
    expect(three.body.status.buckets.NEEDS.allocatedCents).toBe(1_500_000);
    expect(three.body.status.buckets.WANTS.allocatedCents).toBe(900_000);
    expect(three.body.status.buckets.SAVINGS.allocatedCents).toBe(600_000);
    expect(three.body.status.health).toBe('AT_RISK'); // Ahorro por detrás en un mes cerrado.

    const two = await getStatus(user.cookie, twoAgo);
    expect(two.body.status.income).toEqual({
      expectedCents: 4_000_000,
      receivedCents: 0,
      basisCents: 4_000_000,
    });
    expect(two.body.status.totals.spentCents).toBe(0);
    expect(two.body.status.buckets.SAVINGS.status).toBe('WATCH');

    const one = await getStatus(user.cookie, oneAgo);
    expect(one.body.status.income).toEqual({
      expectedCents: 4_000_000,
      receivedCents: 6_000_000,
      basisCents: 6_000_000,
    });
    expect(one.body.status.buckets.NEEDS).toMatchObject({
      allocatedCents: 3_000_000,
      spentCents: 450_000,
      pctUsed: 15,
      status: 'ON_TRACK',
      safeDailyCents: 0,
    });
    expect(one.body.status.buckets.WANTS.allocatedCents).toBe(1_800_000);
    expect(one.body.status.buckets.SAVINGS.allocatedCents).toBe(1_200_000);
    expect(one.body.status.health).toBe('AT_RISK');
    expect(one.body.byCategory).toHaveLength(1);
  });

  it('un mes futuro se evalúa al inicio: sin gasto diario seguro ni proyección', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const next = addMonthsToMonthKey(currentMonth(), 1);

    const res = await getStatus(user.cookie, next);
    const { status } = res.body;
    expect(status.isCurrentMonth).toBe(false);
    expect(status.isPastMonth).toBe(false);
    expect(status.daysElapsed).toBe(1);
    expect(status.daysRemaining).toBe(status.daysInMonth - 1);
    expect(status.cycle).toEqual({
      start: dateInMonthClamped(next, 1),
      end: dateInMonthClamped(next, status.daysInMonth),
      index: 0,
      count: 1,
      daysLeft: 0,
    });
    expect(status.income).toEqual({
      expectedCents: 5_200_000,
      receivedCents: 0,
      basisCents: 5_200_000,
    });
    expect(status.buckets.NEEDS.safeDailyCents).toBe(0);
    expect(status.buckets.WANTS.safeDailyCents).toBe(0);
    expect(status.alerts).toEqual([]);
    expect(status.health).toBe('GOOD');
  });

  it('aísla la información: el estado de una persona no incluye datos de otra', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    await onboardUser(ctx.app, ana.cookie, { fixed: FIXED });
    await onboardUser(ctx.app, beto.cookie, { incomeCents: 3_000_000 });
    await createExpense(ctx.app, ana.cookie, {
      categoryName: 'Supermercado',
      amountCents: 300_000,
      date: today(),
    });
    await createGoal(ctx.app, ana.cookie, { name: 'Meta de Ana', targetCents: 500_000 });

    const betoStatus = await getStatus(beto.cookie);
    expect(betoStatus.statusCode).toBe(200);
    expect(betoStatus.body.status.buckets.NEEDS.spentCents).toBe(0);
    expect(betoStatus.body.status.buckets.WANTS.committedCents).toBe(0);
    expect(betoStatus.body.status.totals.spentCents).toBe(0);
    expect(betoStatus.body.byCategory).toEqual([]);
    expect(betoStatus.body.fixedExpenses).toEqual([]);
    expect(betoStatus.body.goals).toEqual([]);
    expect(betoStatus.body.status.income.basisCents).toBe(3_000_000);

    const anaStatus = await getStatus(ana.cookie);
    expect(anaStatus.body.status.buckets.NEEDS.spentCents).toBe(300_000);
    expect(anaStatus.body.goals.map((g) => g.name)).toEqual(['Meta de Ana']);
  });
});
