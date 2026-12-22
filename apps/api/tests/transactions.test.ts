import {
  addMonthsToMonthKey,
  dateInMonthClamped,
  monthKeyOf,
  todayInSantoDomingo,
  type ApiErrorBody,
  type TransactionDTO,
  type TransactionListResponse,
} from '@ahorritosrd/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  categoryByName,
  closeTestApp,
  createExpense,
  createIncome,
  createTestApp,
  getCategories,
  getFixedExpenses,
  onboardUser,
  registerUser,
  resetDatabase,
  type TestContext,
  type TestUser,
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

async function createTransaction(
  cookie: string,
  payload: Record<string, unknown>,
): Promise<{ statusCode: number; body: TransactionDTO & ApiErrorBody }> {
  const res = await ctx.app.inject({
    method: 'POST',
    url: '/api/v1/transactions',
    payload,
    ...auth(cookie),
  });
  return { statusCode: res.statusCode, body: res.json() };
}

describe('POST /api/v1/transactions', () => {
  it('exige sesión en todas las rutas de movimientos', async () => {
    const calls = [
      { method: 'GET' as const, url: '/api/v1/transactions' },
      { method: 'POST' as const, url: '/api/v1/transactions', payload: {} },
      { method: 'GET' as const, url: '/api/v1/transactions/abc' },
      { method: 'PATCH' as const, url: '/api/v1/transactions/abc', payload: {} },
      { method: 'DELETE' as const, url: '/api/v1/transactions/abc' },
    ];
    for (const call of calls) {
      const res = await ctx.app.inject(call);
      expect(res.statusCode).toBe(401);
      expect((res.json() as ApiErrorBody).error.code).toBe('UNAUTHORIZED');
    }
  });

  it('crea un gasto guardando el bolsillo de su categoría y normaliza la nota', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const categories = await getCategories(ctx.app, user.cookie);
    const delivery = categoryByName(categories, 'Delivery y restaurantes');

    const res = await createTransaction(user.cookie, {
      type: 'EXPENSE',
      amountCents: 145_000,
      date: today(),
      categoryId: delivery.id,
      note: '  Cena con amigos  ',
    });

    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({
      type: 'EXPENSE',
      amountCents: 145_000,
      date: today(),
      note: 'Cena con amigos',
      bucket: 'WANTS',
      fixedExpenseId: null,
      categoryId: delivery.id,
      category: {
        id: delivery.id,
        name: 'Delivery y restaurantes',
        icon: delivery.icon,
        type: 'EXPENSE',
        bucket: 'WANTS',
      },
    });
    expect(typeof res.body.id).toBe('string');
    expect(Number.isNaN(Date.parse(res.body.createdAt))).toBe(false);

    // Nota vacía o solo espacios → null.
    const noNote = await createTransaction(user.cookie, {
      type: 'EXPENSE',
      amountCents: 100,
      date: today(),
      categoryId: categoryByName(categories, 'Supermercado').id,
      note: '   ',
    });
    expect(noNote.statusCode).toBe(201);
    expect(noNote.body.note).toBeNull();
    expect(noNote.body.bucket).toBe('NEEDS');

    expect(await ctx.prisma.transaction.count({ where: { userId: user.userId } })).toBe(2);
  });

  it('crea un ingreso sin bolsillo y guarda la fecha tal cual (sin desfase de zona horaria)', async () => {
    const user = await registerUser(ctx.app);
    const categories = await getCategories(ctx.app, user.cookie);
    const salary = categoryByName(categories, 'Salario');

    const res = await createTransaction(user.cookie, {
      type: 'INCOME',
      amountCents: 2_600_000,
      date: '2026-01-01',
      categoryId: salary.id,
    });

    expect(res.statusCode).toBe(201);
    expect(res.body).toMatchObject({
      type: 'INCOME',
      amountCents: 2_600_000,
      date: '2026-01-01',
      note: null,
      bucket: null,
      fixedExpenseId: null,
      category: { id: salary.id, name: 'Salario', type: 'INCOME', bucket: null },
    });
  });

  it('rechaza categorías del tipo equivocado, ajenas o inexistentes (400 INVALID_CATEGORY)', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    const anaCategories = await getCategories(ctx.app, ana.cookie);
    const betoCategories = await getCategories(ctx.app, beto.cookie);
    const salary = categoryByName(anaCategories, 'Salario');
    const delivery = categoryByName(anaCategories, 'Delivery y restaurantes');

    const cases: Record<string, unknown>[] = [
      // Gasto con categoría de ingreso.
      { type: 'EXPENSE', amountCents: 1_000, date: today(), categoryId: salary.id },
      // Ingreso con categoría de gasto.
      { type: 'INCOME', amountCents: 1_000, date: today(), categoryId: delivery.id },
      // Gasto con categoría de otra persona.
      {
        type: 'EXPENSE',
        amountCents: 1_000,
        date: today(),
        categoryId: categoryByName(betoCategories, 'Delivery y restaurantes').id,
      },
      // Categoría inexistente.
      { type: 'EXPENSE', amountCents: 1_000, date: today(), categoryId: 'no-existe' },
    ];
    for (const payload of cases) {
      const res = await createTransaction(ana.cookie, payload);
      expect(res.statusCode).toBe(400);
      expect((res.body as unknown as ApiErrorBody).error.code).toBe('INVALID_CATEGORY');
    }
    expect(await ctx.prisma.transaction.count()).toBe(0);
  });

  it('valida montos, fechas y tipo de movimiento (400 VALIDATION_ERROR)', async () => {
    const user = await registerUser(ctx.app);
    const categories = await getCategories(ctx.app, user.cookie);
    const delivery = categoryByName(categories, 'Delivery y restaurantes');
    const base = { type: 'EXPENSE', amountCents: 10_000, date: today(), categoryId: delivery.id };

    const invalidPayloads: Record<string, unknown>[] = [
      { ...base, amountCents: 0 },
      { ...base, amountCents: -500 },
      { ...base, amountCents: 10.5 },
      { ...base, amountCents: 1_000_000_000 },
      { ...base, amountCents: '1000' },
      { ...base, date: '2026-02-30' },
      { ...base, date: '21/12/2026' },
      { ...base, date: undefined },
      { ...base, type: 'TRANSFER' },
      { ...base, type: undefined },
      { ...base, categoryId: undefined },
      { ...base, note: 'x'.repeat(201) },
    ];
    for (const payload of invalidPayloads) {
      const res = await createTransaction(user.cookie, payload);
      expect(res.statusCode).toBe(400);
      expect((res.body as unknown as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
    }
    expect(await ctx.prisma.transaction.count()).toBe(0);
  });

  describe('pago de gastos fijos', () => {
    async function seedFixed(cookie: string, active = true): Promise<void> {
      await onboardUser(ctx.app, cookie, {
        fixed: [
          { name: 'Alquiler', amountCents: 1_200_000, categoryName: 'Alquiler', dueDay: 1 },
          {
            name: 'Streaming',
            amountCents: 80_000,
            categoryName: 'Streaming y suscripciones',
            dueDay: 5,
          },
        ],
      });
      if (!active) {
        const fixed = await getFixedExpenses(ctx.app, cookie);
        const alquiler = fixed.find((f) => f.name === 'Alquiler')!;
        await ctx.app.inject({
          method: 'PATCH',
          url: `/api/v1/fixed-expenses/${alquiler.id}`,
          payload: { active: false },
          ...auth(cookie),
        });
      }
    }

    it('usa la categoría del gasto fijo aunque el cliente envíe otra y marca el pago', async () => {
      const user = await registerUser(ctx.app);
      await seedFixed(user.cookie);
      const fixed = await getFixedExpenses(ctx.app, user.cookie);
      const alquiler = fixed.find((f) => f.name === 'Alquiler')!;
      const categories = await getCategories(ctx.app, user.cookie);
      const delivery = categoryByName(categories, 'Delivery y restaurantes');

      const res = await createTransaction(user.cookie, {
        type: 'EXPENSE',
        amountCents: 1_150_000,
        date: today(),
        categoryId: delivery.id,
        fixedExpenseId: alquiler.id,
        note: 'Alquiler con descuento',
      });

      expect(res.statusCode).toBe(201);
      expect(res.body).toMatchObject({
        amountCents: 1_150_000,
        fixedExpenseId: alquiler.id,
        categoryId: alquiler.categoryId,
        bucket: 'NEEDS',
        category: { name: 'Alquiler', bucket: 'NEEDS' },
      });

      const month = currentMonth();
      const listed = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/fixed-expenses?month=${month}`,
        ...auth(user.cookie),
      });
      const after = (
        listed.json() as {
          id: string;
          paidThisMonth: boolean;
          paidTransactionId: string | null;
          paidDate: string | null;
        }[]
      ).find((f) => f.id === alquiler.id)!;
      expect(after).toMatchObject({
        paidThisMonth: true,
        paidTransactionId: res.body.id,
        paidDate: today(),
      });
    });

    it('rechaza un segundo pago del mismo gasto fijo en el mismo mes (409 FIXED_ALREADY_PAID) pero lo permite en otro mes', async () => {
      const user = await registerUser(ctx.app);
      await seedFixed(user.cookie);
      const alquiler = (await getFixedExpenses(ctx.app, user.cookie)).find(
        (f) => f.name === 'Alquiler',
      )!;

      const first = await createTransaction(user.cookie, {
        type: 'EXPENSE',
        amountCents: alquiler.amountCents,
        date: dateInMonthClamped(currentMonth(), 5),
        categoryId: alquiler.categoryId,
        fixedExpenseId: alquiler.id,
      });
      expect(first.statusCode).toBe(201);

      // Mismo mes, otro día → duplicado.
      const duplicate = await createTransaction(user.cookie, {
        type: 'EXPENSE',
        amountCents: alquiler.amountCents,
        date: dateInMonthClamped(currentMonth(), 20),
        categoryId: alquiler.categoryId,
        fixedExpenseId: alquiler.id,
      });
      expect(duplicate.statusCode).toBe(409);
      expect((duplicate.body as unknown as ApiErrorBody).error.code).toBe('FIXED_ALREADY_PAID');

      // Mes anterior → permitido.
      const previousMonth = addMonthsToMonthKey(currentMonth(), -1);
      const previous = await createTransaction(user.cookie, {
        type: 'EXPENSE',
        amountCents: alquiler.amountCents,
        date: dateInMonthClamped(previousMonth, 1),
        categoryId: alquiler.categoryId,
        fixedExpenseId: alquiler.id,
      });
      expect(previous.statusCode).toBe(201);
      expect(previous.body.fixedExpenseId).toBe(alquiler.id);

      // El pago del mes anterior no marca el mes en curso.
      const previousList = await ctx.app.inject({
        method: 'GET',
        url: `/api/v1/fixed-expenses?month=${currentMonth()}`,
        ...auth(user.cookie),
      });
      const currentAlquiler = (
        previousList.json() as { id: string; paidThisMonth: boolean; paidTransactionId: string }[]
      ).find((f) => f.id === alquiler.id)!;
      expect(currentAlquiler.paidThisMonth).toBe(true);
      expect(currentAlquiler.paidTransactionId).toBe(first.body.id);

      expect(await ctx.prisma.transaction.count({ where: { fixedExpenseId: alquiler.id } })).toBe(
        2,
      );
    });

    it('rechaza gastos fijos inactivos, ajenos o inexistentes (400) y fijos en ingresos', async () => {
      const ana = await registerUser(ctx.app);
      const beto = await registerUser(ctx.app);
      await seedFixed(ana.cookie, false);
      await seedFixed(beto.cookie);
      const anaFixed = await getFixedExpenses(ctx.app, ana.cookie);
      const betoFixed = await getFixedExpenses(ctx.app, beto.cookie);
      const inactive = anaFixed.find((f) => f.name === 'Alquiler')!;
      const activeStreaming = anaFixed.find((f) => f.name === 'Streaming')!;
      const foreign = betoFixed.find((f) => f.name === 'Alquiler')!;
      const categories = await getCategories(ctx.app, ana.cookie);
      const salary = categoryByName(categories, 'Salario');

      const inactiveRes = await createTransaction(ana.cookie, {
        type: 'EXPENSE',
        amountCents: 100,
        date: today(),
        categoryId: activeStreaming.categoryId,
        fixedExpenseId: inactive.id,
      });
      expect(inactiveRes.statusCode).toBe(400);
      expect((inactiveRes.body as unknown as ApiErrorBody).error.code).toBe(
        'FIXED_EXPENSE_INACTIVE',
      );

      const foreignRes = await createTransaction(ana.cookie, {
        type: 'EXPENSE',
        amountCents: 100,
        date: today(),
        categoryId: activeStreaming.categoryId,
        fixedExpenseId: foreign.id,
      });
      expect(foreignRes.statusCode).toBe(400);
      expect((foreignRes.body as unknown as ApiErrorBody).error.code).toBe('INVALID_FIXED_EXPENSE');

      const missingRes = await createTransaction(ana.cookie, {
        type: 'EXPENSE',
        amountCents: 100,
        date: today(),
        categoryId: activeStreaming.categoryId,
        fixedExpenseId: 'no-existe',
      });
      expect(missingRes.statusCode).toBe(400);
      expect((missingRes.body as unknown as ApiErrorBody).error.code).toBe('INVALID_FIXED_EXPENSE');

      const incomeRes = await createTransaction(ana.cookie, {
        type: 'INCOME',
        amountCents: 100,
        date: today(),
        categoryId: salary.id,
        fixedExpenseId: activeStreaming.id,
      });
      expect(incomeRes.statusCode).toBe(400);
      expect((incomeRes.body as unknown as ApiErrorBody).error.code).toBe('INVALID_FIXED_EXPENSE');

      expect(await ctx.prisma.transaction.count()).toBe(0);
    });
  });
});

describe('GET /api/v1/transactions (listado, filtros y paginación)', () => {
  async function seedMovements(user: TestUser): Promise<void> {
    await onboardUser(ctx.app, user.cookie);
    const month = currentMonth();
    const previous = addMonthsToMonthKey(month, -1);
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 2_600_000,
      date: dateInMonthClamped(month, 1),
      note: 'AhorritosRD',
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 150_000,
      date: dateInMonthClamped(month, 3),
      note: 'Compra semanal',
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 90_000,
      date: dateInMonthClamped(month, 5),
      note: 'Pizza del viernes',
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 45_000,
      date: dateInMonthClamped(month, 6),
      note: 'Café',
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 120_000,
      date: dateInMonthClamped(previous, 10),
      note: 'Compra del mes pasado',
    });
  }

  async function list(
    cookie: string,
    query: string,
  ): Promise<{ statusCode: number; body: TransactionListResponse & ApiErrorBody }> {
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/transactions${query ? `?${query}` : ''}`,
      ...auth(cookie),
    });
    return { statusCode: res.statusCode, body: res.json() };
  }

  it('lista por defecto los movimientos más recientes primero, con total y paginación', async () => {
    const user = await registerUser(ctx.app);
    await seedMovements(user);

    const all = await list(user.cookie, '');
    expect(all.statusCode).toBe(200);
    expect(all.body.total).toBe(5);
    expect(all.body.page).toBe(1);
    expect(all.body.limit).toBe(50);
    expect(all.body.items.map((tx) => tx.amountCents)).toEqual([
      45_000, 90_000, 150_000, 2_600_000, 120_000,
    ]);
    // Orden por fecha descendente.
    const dates = all.body.items.map((tx) => tx.date);
    expect([...dates].sort().reverse()).toEqual(dates);

    const page1 = await list(user.cookie, 'limit=2&page=1');
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.total).toBe(5);
    const page3 = await list(user.cookie, 'limit=2&page=3');
    expect(page3.body.items).toHaveLength(1);
    expect(page3.body.items[0]!.amountCents).toBe(120_000);
    const page4 = await list(user.cookie, 'limit=2&page=4');
    expect(page4.body.items).toEqual([]);
    expect(page4.body.total).toBe(5);
  });

  it('filtra por mes, rango de fechas, tipo, bolsillo, categoría y texto', async () => {
    const user = await registerUser(ctx.app);
    await seedMovements(user);
    const month = currentMonth();
    const previous = addMonthsToMonthKey(month, -1);
    const categories = await getCategories(ctx.app, user.cookie);
    const delivery = categoryByName(categories, 'Delivery y restaurantes');

    const current = await list(user.cookie, `month=${month}`);
    expect(current.body.total).toBe(4);
    expect(current.body.items.every((tx) => tx.date.startsWith(month))).toBe(true);

    const previousMonth = await list(user.cookie, `month=${previous}`);
    expect(previousMonth.body.items.map((tx) => tx.note)).toEqual(['Compra del mes pasado']);

    const range = await list(
      user.cookie,
      `from=${dateInMonthClamped(month, 3)}&to=${dateInMonthClamped(month, 5)}`,
    );
    expect(range.body.items.map((tx) => tx.amountCents)).toEqual([90_000, 150_000]);

    const incomes = await list(user.cookie, 'type=INCOME');
    expect(incomes.body.total).toBe(1);
    expect(incomes.body.items[0]).toMatchObject({
      type: 'INCOME',
      bucket: null,
      note: 'AhorritosRD',
    });

    const wants = await list(user.cookie, 'bucket=WANTS');
    expect(wants.body.items.map((tx) => tx.amountCents)).toEqual([45_000, 90_000]);

    const byCategory = await list(user.cookie, `categoryId=${delivery.id}`);
    expect(byCategory.body.total).toBe(2);
    expect(byCategory.body.items.every((tx) => tx.categoryId === delivery.id)).toBe(true);

    // q busca en la nota y en el nombre de la categoría (sin distinguir mayúsculas).
    const byNote = await list(user.cookie, 'q=PIZZA');
    expect(byNote.body.items.map((tx) => tx.note)).toEqual(['Pizza del viernes']);
    const byCategoryName = await list(user.cookie, 'q=supermercado');
    expect(byCategoryName.body.total).toBe(2);
    // Se combinan filtros con AND.
    const combined = await list(user.cookie, `month=${month}&bucket=WANTS&q=pizza`);
    expect(combined.body.total).toBe(1);
  });

  it('valida los parámetros de consulta y no mezcla datos de otras personas', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    await seedMovements(ana);
    await onboardUser(ctx.app, beto.cookie);
    await createIncome(ctx.app, beto.cookie, {
      categoryName: 'Salario',
      amountCents: 777,
      date: today(),
    });

    for (const query of [
      'month=2026-13',
      'from=2026-02-30',
      'type=OTRO',
      'bucket=OTRO',
      'page=0',
      'page=abc',
      'limit=101',
      'limit=0',
    ]) {
      const res = await list(ana.cookie, query);
      expect(res.statusCode).toBe(400);
      expect((res.body as unknown as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
    }

    const betoList = await list(beto.cookie, '');
    expect(betoList.body.total).toBe(1);
    expect(betoList.body.items[0]!.amountCents).toBe(777);

    // Filtros por ids ajenos simplemente no devuelven nada.
    const anaCategories = await getCategories(ctx.app, ana.cookie);
    const foreignFilter = await list(beto.cookie, `categoryId=${anaCategories[0]!.id}`);
    expect(foreignFilter.body.total).toBe(0);
  });
});

describe('GET, PATCH y DELETE /api/v1/transactions/:id', () => {
  it('obtiene, edita monto, nota, fecha y categoría (actualizando el bolsillo instantáneo)', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const categories = await getCategories(ctx.app, user.cookie);
    const delivery = categoryByName(categories, 'Delivery y restaurantes');
    const groceries = categoryByName(categories, 'Supermercado');
    const created = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 80_000,
      date: today(),
      note: 'Inicial',
    });

    const fetched = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${created.id}`,
      ...auth(user.cookie),
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.json()).toEqual(created);

    // Cambiar a una categoría de Necesidades → el bolsillo pasa a NEEDS.
    const patched = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${created.id}`,
      payload: {
        amountCents: 95_000,
        note: '  Corregido  ',
        categoryId: groceries.id,
        date: '2026-03-15',
      },
      ...auth(user.cookie),
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({
      id: created.id,
      amountCents: 95_000,
      note: 'Corregido',
      date: '2026-03-15',
      categoryId: groceries.id,
      bucket: 'NEEDS',
      category: { name: 'Supermercado', bucket: 'NEEDS' },
      type: 'EXPENSE',
      fixedExpenseId: null,
    });

    // Nota null la borra.
    const cleared = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${created.id}`,
      payload: { note: null },
      ...auth(user.cookie),
    });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().note).toBeNull();

    // Volver a Delivery: el bolsillo vuelve a WANTS.
    const back = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${created.id}`,
      payload: { categoryId: delivery.id },
      ...auth(user.cookie),
    });
    expect(back.json()).toMatchObject({ categoryId: delivery.id, bucket: 'WANTS' });
  });

  it('valida los cambios (tipo de categoría, payload) y no permite tocar movimientos ajenos', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    await onboardUser(ctx.app, ana.cookie);
    await onboardUser(ctx.app, beto.cookie);
    const anaCategories = await getCategories(ctx.app, ana.cookie);
    const betoCategories = await getCategories(ctx.app, beto.cookie);

    const expense = await createExpense(ctx.app, ana.cookie, {
      categoryName: 'Supermercado',
      amountCents: 50_000,
      date: today(),
    });
    const income = await createIncome(ctx.app, ana.cookie, {
      categoryName: 'Salario',
      amountCents: 500_000,
      date: today(),
    });

    const badCategory = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${expense.id}`,
      payload: { categoryId: categoryByName(anaCategories, 'Salario').id },
      ...auth(ana.cookie),
    });
    expect(badCategory.statusCode).toBe(400);
    expect((badCategory.json() as ApiErrorBody).error.code).toBe('INVALID_CATEGORY');

    const foreignCategory = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${expense.id}`,
      payload: { categoryId: categoryByName(betoCategories, 'Supermercado').id },
      ...auth(ana.cookie),
    });
    expect(foreignCategory.statusCode).toBe(400);
    expect((foreignCategory.json() as ApiErrorBody).error.code).toBe('INVALID_CATEGORY');

    const incomeWithExpenseCategory = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${income.id}`,
      payload: { categoryId: categoryByName(anaCategories, 'Supermercado').id },
      ...auth(ana.cookie),
    });
    expect(incomeWithExpenseCategory.statusCode).toBe(400);

    for (const payload of [
      { amountCents: 0 },
      { amountCents: 10.5 },
      { date: '2026-02-30' },
      { note: 'x'.repeat(201) },
    ]) {
      const res = await ctx.app.inject({
        method: 'PATCH',
        url: `/api/v1/transactions/${expense.id}`,
        payload,
        ...auth(ana.cookie),
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');
    }

    // El tipo y el gasto fijo no se pueden cambiar por PATCH: se ignoran silenciosamente.
    const ignoredType = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${expense.id}`,
      payload: { type: 'INCOME', fixedExpenseId: null },
      ...auth(ana.cookie),
    });
    expect(ignoredType.statusCode).toBe(200);
    expect(ignoredType.json()).toMatchObject({
      type: 'EXPENSE',
      amountCents: 50_000,
      fixedExpenseId: null,
    });

    // Otra persona no puede ver, editar ni borrar.
    for (const call of [
      { method: 'GET' as const, url: `/api/v1/transactions/${expense.id}` },
      {
        method: 'PATCH' as const,
        url: `/api/v1/transactions/${expense.id}`,
        payload: { amountCents: 1 },
      },
      { method: 'DELETE' as const, url: `/api/v1/transactions/${expense.id}` },
    ]) {
      const res = await ctx.app.inject({ ...call, ...auth(beto.cookie) });
      expect(res.statusCode).toBe(404);
      expect((res.json() as ApiErrorBody).error.code).toBe('TRANSACTION_NOT_FOUND');
    }
    const stillThere = await ctx.prisma.transaction.findUnique({ where: { id: expense.id } });
    expect(stillThere?.amountCents).toBe(50_000);
  });

  it('al mover de mes un pago de gasto fijo evita duplicar el pago en el mes destino', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, {
      fixed: [{ name: 'Alquiler', amountCents: 1_200_000, categoryName: 'Alquiler', dueDay: 1 }],
    });
    const alquiler = (await getFixedExpenses(ctx.app, user.cookie))[0]!;
    const month = currentMonth();
    const previous = addMonthsToMonthKey(month, -1);

    const currentPayment = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: alquiler.amountCents,
      date: dateInMonthClamped(month, 1),
      fixedExpenseId: alquiler.id,
    });
    const previousPayment = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: alquiler.amountCents,
      date: dateInMonthClamped(previous, 1),
      fixedExpenseId: alquiler.id,
    });

    // Mover el pago actual al mes anterior (donde ya hay otro pago) → 409.
    const conflictRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${currentPayment.id}`,
      payload: { date: dateInMonthClamped(previous, 15) },
      ...auth(user.cookie),
    });
    expect(conflictRes.statusCode).toBe(409);
    expect((conflictRes.json() as ApiErrorBody).error.code).toBe('FIXED_ALREADY_PAID');
    expect(
      (await ctx.prisma.transaction.findUniqueOrThrow({ where: { id: currentPayment.id } })).date
        .toISOString()
        .slice(0, 10),
    ).toBe(dateInMonthClamped(month, 1));

    // Moverlo dentro del mismo mes sí se permite.
    const okRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${currentPayment.id}`,
      payload: { date: dateInMonthClamped(month, 3), amountCents: 1_210_000 },
      ...auth(user.cookie),
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toMatchObject({
      date: dateInMonthClamped(month, 3),
      amountCents: 1_210_000,
    });

    // Mover el pago anterior a un mes vacío (hace 2 meses) se permite.
    const twoMonthsAgo = addMonthsToMonthKey(month, -2);
    const freeRes = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/transactions/${previousPayment.id}`,
      payload: { date: dateInMonthClamped(twoMonthsAgo, 2) },
      ...auth(user.cookie),
    });
    expect(freeRes.statusCode).toBe(200);
  });

  it('DELETE elimina el movimiento (204) y luego devuelve 404', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const expense = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Supermercado',
      amountCents: 50_000,
      date: today(),
    });

    const deleted = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/transactions/${expense.id}`,
      ...auth(user.cookie),
    });
    expect(deleted.statusCode).toBe(204);
    expect(deleted.body).toBe('');
    expect(await ctx.prisma.transaction.findUnique({ where: { id: expense.id } })).toBeNull();

    const again = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${expense.id}`,
      ...auth(user.cookie),
    });
    expect(again.statusCode).toBe(404);
  });

  it('al borrar el pago de un gasto fijo, el fijo vuelve a quedar pendiente en el mes', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, {
      fixed: [
        {
          name: 'Streaming',
          amountCents: 80_000,
          categoryName: 'Streaming y suscripciones',
          dueDay: 5,
        },
      ],
    });
    const streaming = (await getFixedExpenses(ctx.app, user.cookie))[0]!;
    const payment = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Streaming y suscripciones',
      amountCents: streaming.amountCents,
      date: today(),
      fixedExpenseId: streaming.id,
    });

    await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/transactions/${payment.id}`,
      ...auth(user.cookie),
    });
    const list = await getFixedExpenses(ctx.app, user.cookie, currentMonth());
    expect(list[0]).toMatchObject({
      id: streaming.id,
      paidThisMonth: false,
      paidTransactionId: null,
      paidDate: null,
    });
  });
});
