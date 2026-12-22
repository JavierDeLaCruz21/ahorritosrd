import type { Category } from '@prisma/client';
import {
  fixedExpenseCreateSchema,
  fixedExpenseUpdateSchema,
  isoDateToUtcDate,
  monthRange,
  monthSchema,
  type FixedExpenseDTO,
} from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound } from '../errors';
import { parseWith, routeParam } from '../lib/http';
import { toFixedExpenseDTO } from '../lib/mappers';
import { fixedPaymentsForMonth, paymentInfoFor } from '../services/budget';

const fixedListQuerySchema = z.object({
  month: monthSchema.optional(),
});

export async function fixedExpensesRoutes(app: FastifyInstance): Promise<void> {
  const { prisma } = app;
  app.addHook('preHandler', app.requireAuth);

  async function findOwned(userId: string, id: string) {
    const fixed = await prisma.fixedExpense.findFirst({
      where: { id, userId },
      include: { category: true },
    });
    if (!fixed) throw notFound('Gasto fijo no encontrado', 'FIXED_EXPENSE_NOT_FOUND');
    return fixed;
  }

  async function getExpenseCategory(userId: string, categoryId: string): Promise<Category> {
    const category = await prisma.category.findFirst({
      where: { id: categoryId, userId, type: 'EXPENSE' },
    });
    if (!category) throw badRequest('La categoría no es válida para un gasto', 'INVALID_CATEGORY');
    return category;
  }

  // GET /api/v1/fixed-expenses?month=YYYY-MM
  app.get('/fixed-expenses', async (request, reply) => {
    const userId = request.auth!.user.id;
    const query = parseWith(fixedListQuerySchema, request.query);

    const fixedExpenses = await prisma.fixedExpense.findMany({
      where: { userId },
      include: { category: true },
      orderBy: [{ active: 'desc' }, { dueDay: 'asc' }, { name: 'asc' }],
    });

    let payments = new Map<string, ReturnType<typeof paymentInfoFor>>();
    if (query.month) {
      const { start, end } = monthRange(query.month);
      const paidTransactions = await prisma.transaction.findMany({
        where: {
          userId,
          type: 'EXPENSE',
          fixedExpenseId: { not: null },
          date: { gte: isoDateToUtcDate(start), lte: isoDateToUtcDate(end) },
        },
        include: { category: true },
      });
      payments = fixedPaymentsForMonth(paidTransactions, query.month);
    }

    const withPayment = Boolean(query.month);
    const body: FixedExpenseDTO[] = fixedExpenses.map((fixed) =>
      toFixedExpenseDTO(fixed, withPayment ? paymentInfoFor(fixed.id, payments) : undefined),
    );
    return reply.send(body);
  });

  // POST /api/v1/fixed-expenses
  app.post('/fixed-expenses', async (request, reply) => {
    const userId = request.auth!.user.id;
    const input = parseWith(fixedExpenseCreateSchema, request.body);
    await getExpenseCategory(userId, input.categoryId);

    const created = await prisma.fixedExpense.create({
      data: {
        userId,
        name: input.name,
        amountCents: input.amountCents,
        categoryId: input.categoryId,
        dueDay: input.dueDay,
        active: input.active,
      },
      include: { category: true },
    });
    return reply.status(201).send(toFixedExpenseDTO(created));
  });

  // PATCH /api/v1/fixed-expenses/:id
  app.patch('/fixed-expenses/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const input = parseWith(fixedExpenseUpdateSchema, request.body);
    const fixed = await findOwned(userId, id);

    if (input.categoryId !== undefined) {
      await getExpenseCategory(userId, input.categoryId);
    }

    const updated = await prisma.fixedExpense.update({
      where: { id: fixed.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.amountCents !== undefined ? { amountCents: input.amountCents } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.dueDay !== undefined ? { dueDay: input.dueDay } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
      include: { category: true },
    });
    return reply.send(toFixedExpenseDTO(updated));
  });

  // DELETE /api/v1/fixed-expenses/:id
  app.delete('/fixed-expenses/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const fixed = await findOwned(userId, id);
    // Los movimientos que lo pagaron se conservan (fixedExpenseId queda en null).
    await prisma.fixedExpense.delete({ where: { id: fixed.id } });
    return reply.status(204).send();
  });
}
