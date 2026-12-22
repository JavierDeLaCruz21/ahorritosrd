import {
  DEFAULT_CATEGORIES,
  addMonthsToMonthKey,
  dateInMonthClamped,
  monthKeyOf,
  todayInSantoDomingo,
  type ApiErrorBody,
  type CategoryDTO,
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

describe('GET /api/v1/categories', () => {
  it('devuelve las categorías por defecto: primero gastos (con bolsillo) y luego ingresos', async () => {
    const user = await registerUser(ctx.app);
    const categories = await getCategories(ctx.app, user.cookie);

    expect(categories).toHaveLength(DEFAULT_CATEGORIES.length);
    const firstIncomeIndex = categories.findIndex((category) => category.type === 'INCOME');
    expect(firstIncomeIndex).toBe(DEFAULT_CATEGORIES.filter((c) => c.type === 'EXPENSE').length);
    for (const category of categories) {
      expect(category.isSystem).toBe(true);
      if (category.type === 'EXPENSE') expect(category.bucket).not.toBeNull();
      else expect(category.bucket).toBeNull();
      expect(category).not.toHaveProperty('spentThisMonthCents');
    }
  });

  it('con ?month= incluye lo gastado por categoría en ese mes (solo gastos)', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const today = todayInSantoDomingo();
    const month = monthKeyOf(today);
    const previousMonth = addMonthsToMonthKey(month, -1);

    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 100_000,
      date: today,
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 45_000,
      date: today,
    });
    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Delivery y restaurantes',
      amountCents: 999_000,
      date: dateInMonthClamped(previousMonth, 10),
    });
    await createIncome(ctx.app, user.cookie, {
      categoryName: 'Salario',
      amountCents: 500_000,
      date: today,
    });

    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/categories?month=${month}`,
      ...auth(user.cookie),
    });
    expect(res.statusCode).toBe(200);
    const categories = res.json() as CategoryDTO[];
    expect(categoryByName(categories, 'Delivery y restaurantes').spentThisMonthCents).toBe(145_000);
    expect(categoryByName(categories, 'Supermercado').spentThisMonthCents).toBe(0);
    expect(categoryByName(categories, 'Salario').spentThisMonthCents).toBeUndefined();

    const invalid = await ctx.app.inject({
      method: 'GET',
      url: '/api/v1/categories?month=2026-13',
      ...auth(user.cookie),
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('aísla las categorías por usuario', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'Mascotas', type: 'EXPENSE', bucket: 'WANTS', icon: 'paw-print' },
      ...auth(ana.cookie),
    });

    const betoCategories = await getCategories(ctx.app, beto.cookie);
    expect(betoCategories.some((category) => category.name === 'Mascotas')).toBe(false);
    expect(betoCategories).toHaveLength(DEFAULT_CATEGORIES.length);
  });
});

describe('POST /api/v1/categories', () => {
  it('crea categorías propias de gasto e ingreso', async () => {
    const user = await registerUser(ctx.app);

    const expense = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'Mascotas', type: 'EXPENSE', bucket: 'WANTS', icon: 'paw-print' },
      ...auth(user.cookie),
    });
    expect(expense.statusCode).toBe(201);
    const created = expense.json() as CategoryDTO;
    expect(created).toMatchObject({
      name: 'Mascotas',
      type: 'EXPENSE',
      bucket: 'WANTS',
      icon: 'paw-print',
      isSystem: false,
    });
    expect(created.sortOrder).toBeGreaterThan(
      Math.max(
        ...DEFAULT_CATEGORIES.map((category, index) => ({ type: category.type, index }))
          .filter((entry) => entry.type === 'EXPENSE')
          .map((entry) => entry.index),
      ),
    );

    const income = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'Bono', type: 'INCOME' },
      ...auth(user.cookie),
    });
    expect(income.statusCode).toBe(201);
    expect(income.json()).toMatchObject({
      name: 'Bono',
      type: 'INCOME',
      bucket: null,
      icon: 'circle',
    });
  });

  it('rechaza nombres duplicados (sin distinguir mayúsculas) en el mismo tipo y valida el bolsillo', async () => {
    const user = await registerUser(ctx.app);

    const duplicate = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'alquiler', type: 'EXPENSE', bucket: 'NEEDS' },
      ...auth(user.cookie),
    });
    expect(duplicate.statusCode).toBe(409);
    expect((duplicate.json() as ApiErrorBody).error.code).toBe('CATEGORY_EXISTS');

    // Mismo nombre pero otro tipo: permitido (el nombre único es por tipo).
    const otherType = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'Alquiler', type: 'INCOME' },
      ...auth(user.cookie),
    });
    expect(otherType.statusCode).toBe(201);

    const noBucket = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'Sin sobre', type: 'EXPENSE' },
      ...auth(user.cookie),
    });
    expect(noBucket.statusCode).toBe(400);
    expect((noBucket.json() as ApiErrorBody).error.code).toBe('VALIDATION_ERROR');

    const incomeWithBucket = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/categories',
      payload: { name: 'Bono raro', type: 'INCOME', bucket: 'NEEDS' },
      ...auth(user.cookie),
    });
    expect(incomeWithBucket.statusCode).toBe(400);
  });
});

describe('PATCH y DELETE /api/v1/categories/:id', () => {
  it('edita nombre, icono y bolsillo; los movimientos previos conservan su bolsillo original', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie);
    const categories = await getCategories(ctx.app, user.cookie);
    const viajes = categoryByName(categories, 'Viajes');

    const expense = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Viajes',
      amountCents: 200_000,
      date: todayInSantoDomingo(),
    });
    expect(expense.bucket).toBe('WANTS');

    const patched = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/categories/${viajes.id}`,
      payload: { name: 'Viajes y escapadas', icon: 'palmtree', bucket: 'NEEDS' },
      ...auth(user.cookie),
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json()).toMatchObject({
      id: viajes.id,
      name: 'Viajes y escapadas',
      icon: 'palmtree',
      bucket: 'NEEDS',
    });

    // El movimiento es una instantánea: sigue en Deseos.
    const transaction = await ctx.app.inject({
      method: 'GET',
      url: `/api/v1/transactions/${expense.id}`,
      ...auth(user.cookie),
    });
    expect(transaction.json()).toMatchObject({ bucket: 'WANTS', categoryId: viajes.id });

    // Un gasto nuevo con la misma categoría ya usa el bolsillo nuevo.
    const next = await createExpense(ctx.app, user.cookie, {
      categoryName: 'Viajes y escapadas',
      amountCents: 50_000,
      date: todayInSantoDomingo(),
    });
    expect(next.bucket).toBe('NEEDS');
  });

  it('rechaza renombrar a un nombre existente, poner bolsillo a un ingreso y tocar categorías ajenas', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    const anaCategories = await getCategories(ctx.app, ana.cookie);
    const betoCategories = await getCategories(ctx.app, beto.cookie);

    const duplicate = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/categories/${categoryByName(anaCategories, 'Viajes').id}`,
      payload: { name: 'ropa y compras' },
      ...auth(ana.cookie),
    });
    expect(duplicate.statusCode).toBe(409);
    expect((duplicate.json() as ApiErrorBody).error.code).toBe('CATEGORY_EXISTS');

    const incomeBucket = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/categories/${categoryByName(anaCategories, 'Salario').id}`,
      payload: { bucket: 'NEEDS' },
      ...auth(ana.cookie),
    });
    expect(incomeBucket.statusCode).toBe(400);
    expect((incomeBucket.json() as ApiErrorBody).error.code).toBe('INVALID_BUCKET');

    const foreign = categoryByName(betoCategories, 'Viajes');
    const patchForeign = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/v1/categories/${foreign.id}`,
      payload: { name: 'Hackeada' },
      ...auth(ana.cookie),
    });
    expect(patchForeign.statusCode).toBe(404);
    expect((patchForeign.json() as ApiErrorBody).error.code).toBe('CATEGORY_NOT_FOUND');

    const deleteForeign = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/categories/${foreign.id}`,
      ...auth(ana.cookie),
    });
    expect(deleteForeign.statusCode).toBe(404);
    expect(await ctx.prisma.category.findUnique({ where: { id: foreign.id } })).not.toBeNull();
  });

  it('solo permite borrar categorías sin movimientos ni gastos fijos', async () => {
    const user = await registerUser(ctx.app);
    await onboardUser(ctx.app, user.cookie, {
      fixed: [{ name: 'Alquiler', amountCents: 1_200_000, categoryName: 'Alquiler', dueDay: 1 }],
    });
    const categories = await getCategories(ctx.app, user.cookie);

    const inUseByFixed = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/categories/${categoryByName(categories, 'Alquiler').id}`,
      ...auth(user.cookie),
    });
    expect(inUseByFixed.statusCode).toBe(409);
    expect((inUseByFixed.json() as ApiErrorBody).error.code).toBe('CATEGORY_IN_USE');

    await createExpense(ctx.app, user.cookie, {
      categoryName: 'Viajes',
      amountCents: 90_000,
      date: todayInSantoDomingo(),
    });
    const inUseByTransaction = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/categories/${categoryByName(categories, 'Viajes').id}`,
      ...auth(user.cookie),
    });
    expect(inUseByTransaction.statusCode).toBe(409);

    const unused = categoryByName(categories, 'Hobbies');
    const deleted = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/v1/categories/${unused.id}`,
      ...auth(user.cookie),
    });
    expect(deleted.statusCode).toBe(204);
    expect(await ctx.prisma.category.findUnique({ where: { id: unused.id } })).toBeNull();

    const after = await getCategories(ctx.app, user.cookie);
    expect(after.some((category) => category.name === 'Hobbies')).toBe(false);
  });
});
