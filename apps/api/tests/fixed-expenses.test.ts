import {
  monthKeyOf,
  todayInSantoDomingo,
  type ApiErrorBody,
  type FixedExpenseDTO,
  type TransactionDTO,
} from '@ahorritosrd/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  categoryByName,
  closeTestApp,
  createExpense,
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

async function seedFixed(cookie: string): Promise<void> {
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
}

describe('CRUD de gastos fijos', () => {
  it('crea, lista y actualiza un gasto fijo', async () => {
    const user = await registerUser(ctx.app);
    const categories = await getCategories(ctx.app, user.cookie);
    const internet = categoryByName(categories, 'Servicios del hogar');

    const created = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/fixed-expenses',
      payload: {
        name: 'Internet fibra',
        amountCents: 250_000,
        categoryId: internet.id,
        dueDay: 20,
      },
      ...auth(user.cookie),
    });
    expect(created.statusCode).toBe(201);
    const fixed = created.json() as FixedExpenseDTO;
    expect(fixed).toMatchObject({
      name: 'Internet fibra',
      amountCents: 250_000,
      dueDay: 20,
      active: true,
      categoryId: internet.id,
      category: {
        id: internet.id,
        name: 'Servicios del hogar',
        icon: 'plug',
        type: 'EXPENSE',
        bucket: 'NEEDS',
      },
    });
    expect(fixed).not.toHaveProperty('paidThisMonth');

    const patched = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/fixed-expenses/${fixed.id}`,
      payload: { amountCents: 270_000, dueDay: 22, active: false, name: 'Internet 300 Mbps' },
      ...auth(user.cookie),
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({
      id: fixed.id,
      name: 'Internet 300 Mbps',
      amountCents: 270_000,
      dueDay: 22,
      active: false,
    });

    const list = await getFixedExpenses(ctx.app, user.cookie);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: fixed.id, active: false });
  });

  it('valida categoría (debe ser de gasto y propia) y rango de día de vencimiento', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    const anaCategories = await getCategories(ctx.app, ana.cookie);
    const betoCategories = await getCategories(ctx.app, beto.cookie);

    const invalidCategoryPayloads = [
      {
        name: 'Salario fijo',
        amountCents: 100_000,
        categoryId: categoryByName(anaCategories, 'Salario').id,
        dueDay: 1,
      },
      {
        name: 'Casa de Beto',
        amountCents: 100_000,
        categoryId: categoryByName(betoCategories, 'Alquiler').id,
        dueDay: 1,
      },
      { name: 'Inexistente', amountCents: 100_000, categoryId: 'no-existe', dueDay: 1 },
    ];
    for (const payload of invalidCategoryPayloads) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/fixed-expenses',
        payload,
        ...auth(ana.cookie),
      });
      expect(res.statusCode).toBe(400);
      expect((res.json() as ApiErrorBody).error.code).toBe('INVALID_CATEGORY');
    }

    const alquiler = categoryByName(anaCategories, 'Alquiler').id;
    for (const payload of [
      { name: 'Día 32', amountCents: 100_000, categoryId: alquiler, dueDay: 32 },
      { name: 'Día 0', amountCents: 100_000, categoryId: alquiler, dueDay: 0 },
      { name: 'Monto cero', amountCents: 0, categoryId: alquiler, dueDay: 1 },
    ]) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/v1/fixed-expenses',
        payload,
        ...auth(ana.cookie),
      });
      expect(res.statusCode).toBe(400);
    }
    expect(await ctx.prisma.fixedExpense.count()).toBe(0);
  });

  it('no permite ver ni modificar gastos fijos de otra persona', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    await seedFixed(ana.cookie);
    const [fixed] = await getFixedExpenses(ctx.app, ana.cookie);

    const patch = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/fixed-expenses/${fixed!.id}`,
      payload: { amountCents: 1 },
      ...auth(beto.cookie),
    });
    expect(patch.statusCode).toBe(404);
    expect((patch.json() as ApiErrorBody).error.code).toBe('FIXED_EXPENSE_NOT_FOUND');

    const remove = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/fixed-expenses/${fixed!.id}`,
      ...auth(beto.cookie),
    });
    expect(remove.statusCode).toBe(404);

    expect(await getFixedExpenses(ctx.app, beto.cookie)).toEqual([]);
    expect(await getFixedExpenses(ctx.app, ana.cookie)).toHaveLength(2);
  });
});

describe('pago de gastos fijos y estado del mes', () => {
  it('marca el fijo como pagado solo en el mes en que tiene un gasto vinculado', async () => {
    const user = await registerUser(ctx.app);
    await seedFixed(user.cookie);
    const month = monthKeyOf(todayInSantoDomingo());
    const fixed = await getFixedExpenses(ctx.app, user.cookie, month);
    const alquiler = fixed.find((f) => f.name === 'Alquiler')!;
    expect(fixed.every((f) => f.paidThisMonth === false && f.paidTransactionId === null)).toBe(
      true,
    );

    const payment = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: alquiler.amountCents,
      date: todayInSantoDomingo(),
      fixedExpenseId: alquiler.id,
    });
    expect(payment.fixedExpenseId).toBe(alquiler.id);

    const after = await getFixedExpenses(ctx.app, user.cookie, month);
    const paidRent = after.find((f) => f.id === alquiler.id)!;
    expect(paidRent).toMatchObject({
      paidThisMonth: true,
      paidTransactionId: payment.id,
      paidDate: todayInSantoDomingo(),
    });
    expect(after.find((f) => f.name === 'Streaming')?.paidThisMonth).toBe(false);
  });

  it('al borrar un gasto fijo, sus pagos previos se conservan como gastos normales', async () => {
    const user = await registerUser(ctx.app);
    await seedFixed(user.cookie);
    const fixed = await getFixedExpenses(ctx.app, user.cookie);
    const alquiler = fixed.find((f) => f.name === 'Alquiler')!;

    const payment = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Alquiler',
      amountCents: alquiler.amountCents,
      date: todayInSantoDomingo(),
      fixedExpenseId: alquiler.id,
    });

    const deleted = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/fixed-expenses/${alquiler.id}`,
      ...auth(user.cookie),
    });
    expect(deleted.statusCode).toBe(204);

    const remaining = await getFixedExpenses(ctx.app, user.cookie);
    expect(remaining.map((f) => f.name)).toEqual(['Streaming']);

    const tx = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${payment.id}`,
      ...auth(user.cookie),
    });
    expect(tx.statusCode).toBe(200);
    const body = tx.json() as TransactionDTO;
    expect(body.fixedExpenseId).toBeNull();
    expect(body.bucket).toBe('NEEDS');
    expect(body.amountCents).toBe(alquiler.amountCents);
  });
});
