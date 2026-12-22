import type { Category, Prisma } from '@prisma/client';
import {
  isoDateToUtcDate,
  monthKeyOf,
  monthRange,
  transactionCreateSchema,
  transactionListQuerySchema,
  transactionUpdateSchema,
  utcDateToISODate,
  type TransactionDTO,
  type TransactionListResponse,
} from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { badRequest, conflict, notFound } from '../errors';
import { normalizeNote, parseWith, routeParam } from '../lib/http';
import { toTransactionDTO } from '../lib/mappers';

export async function transactionsRoutes(app: FastifyInstance): Promise<void> {
  const { prisma } = app;
  app.addHook('preHandler', app.requireAuth);

  async function findOwned(userId: string, id: string) {
    const transaction = await prisma.transaction.findFirst({
      where: { id, userId },
      include: { category: true },
    });
    if (!transaction) throw notFound('Movimiento no encontrado', 'TRANSACTION_NOT_FOUND');
    return transaction;
  }

  async function findCategory(
    userId: string,
    categoryId: string,
    type: 'INCOME' | 'EXPENSE',
  ): Promise<Category> {
    const category = await prisma.category.findFirst({ where: { id: categoryId, userId, type } });
    if (!category) {
      throw badRequest(
        type === 'INCOME'
          ? 'La categoría no corresponde a un ingreso'
          : 'La categoría no corresponde a un gasto',
        'INVALID_CATEGORY',
      );
    }
    return category;
  }

  // GET /api/v1/transactions
  app.get('/transactions', async (request, reply) => {
    const userId = request.auth!.user.id;
    const query = parseWith(transactionListQuerySchema, request.query);

    const where: Prisma.TransactionWhereInput = { userId };
    if (query.month) {
      const { start, end } = monthRange(query.month);
      where.date = { gte: isoDateToUtcDate(start), lte: isoDateToUtcDate(end) };
    } else if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: isoDateToUtcDate(query.from) } : {}),
        ...(query.to ? { lte: isoDateToUtcDate(query.to) } : {}),
      };
    }
    if (query.type) where.type = query.type;
    if (query.bucket) where.bucket = query.bucket;
    if (query.categoryId) where.categoryId = query.categoryId;
    const search = query.q?.trim();
    if (search) {
      where.OR = [
        { note: { contains: search, mode: 'insensitive' } },
        { category: { name: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const [total, items] = await prisma.$transaction([
      prisma.transaction.count({ where }),
      prisma.transaction.findMany({
        where,
        include: { category: true },
        orderBy: [{ date: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
    ]);

    const body: TransactionListResponse = {
      items: items.map(toTransactionDTO),
      total,
      page: query.page,
      limit: query.limit,
    };
    return reply.send(body);
  });

  // POST /api/v1/transactions
  app.post('/transactions', async (request, reply) => {
    const userId = request.auth!.user.id;
    const input = parseWith(transactionCreateSchema, request.body);

    let category: Category;
    let fixedExpenseId: string | null = null;

    if (input.type === 'INCOME') {
      if (input.fixedExpenseId) {
        throw badRequest('Solo los gastos pueden pagar un gasto fijo', 'INVALID_FIXED_EXPENSE');
      }
      category = await findCategory(userId, input.categoryId, 'INCOME');
    } else if (input.fixedExpenseId) {
      // Pagar un gasto fijo: se usa la categoría del fijo (aunque el cliente envíe otra)
      // y solo se permite un pago por fijo y mes.
      const fixed = await prisma.fixedExpense.findFirst({
        where: { id: input.fixedExpenseId, userId },
        include: { category: true },
      });
      if (!fixed || fixed.category.type !== 'EXPENSE') {
        throw badRequest('Gasto fijo inválido', 'INVALID_FIXED_EXPENSE');
      }
      if (!fixed.active) {
        throw badRequest('No puedes pagar un gasto fijo inactivo', 'FIXED_EXPENSE_INACTIVE');
      }
      const { start, end } = monthRange(monthKeyOf(input.date));
      const alreadyPaid = await prisma.transaction.findFirst({
        where: {
          userId,
          type: 'EXPENSE',
          fixedExpenseId: fixed.id,
          date: { gte: isoDateToUtcDate(start), lte: isoDateToUtcDate(end) },
        },
        select: { id: true },
      });
      if (alreadyPaid) {
        throw conflict('Ese gasto fijo ya está pagado en ese mes', 'FIXED_ALREADY_PAID');
      }
      category = fixed.category;
      fixedExpenseId = fixed.id;
    } else {
      category = await findCategory(userId, input.categoryId, 'EXPENSE');
    }

    const created = await prisma.transaction.create({
      data: {
        userId,
        type: input.type,
        amountCents: input.amountCents,
        date: isoDateToUtcDate(input.date),
        note: normalizeNote(input.note),
        bucket: input.type === 'EXPENSE' ? category.bucket : null,
        categoryId: category.id,
        fixedExpenseId,
      },
      include: { category: true },
    });
    const body: TransactionDTO = toTransactionDTO(created);
    return reply.status(201).send(body);
  });

  // GET /api/v1/transactions/:id
  app.get('/transactions/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const transaction = await findOwned(userId, id);
    return reply.send(toTransactionDTO(transaction));
  });

  // PATCH /api/v1/transactions/:id
  app.patch('/transactions/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const existing = await findOwned(userId, id);
    const input = parseWith(transactionUpdateSchema, request.body);

    const data: Prisma.TransactionUpdateInput = {};
    if (input.amountCents !== undefined) data.amountCents = input.amountCents;
    if (input.note !== undefined) data.note = normalizeNote(input.note);

    if (input.date !== undefined) {
      const targetMonth = monthKeyOf(input.date);
      const currentMonth = utcDateToISODate(existing.date).slice(0, 7);
      // Si el movimiento paga un gasto fijo y cambia de mes, no puede duplicar el pago.
      if (existing.fixedExpenseId && targetMonth !== currentMonth) {
        const { start, end } = monthRange(targetMonth);
        const otherPayment = await prisma.transaction.findFirst({
          where: {
            userId,
            type: 'EXPENSE',
            fixedExpenseId: existing.fixedExpenseId,
            id: { not: existing.id },
            date: { gte: isoDateToUtcDate(start), lte: isoDateToUtcDate(end) },
          },
          select: { id: true },
        });
        if (otherPayment) {
          throw conflict(
            'Ese gasto fijo ya está pagado en el mes de destino',
            'FIXED_ALREADY_PAID',
          );
        }
      }
      data.date = isoDateToUtcDate(input.date);
    }

    if (input.categoryId !== undefined && input.categoryId !== existing.categoryId) {
      const category = await findCategory(userId, input.categoryId, existing.type);
      data.category = { connect: { id: category.id } };
      // El bolsillo del gasto es una instantánea: al cambiar de categoría se actualiza.
      if (existing.type === 'EXPENSE') data.bucket = category.bucket;
    }

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data,
      include: { category: true },
    });
    return reply.send(toTransactionDTO(updated));
  });

  // DELETE /api/v1/transactions/:id
  app.delete('/transactions/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const transaction = await findOwned(userId, id);
    await prisma.transaction.delete({ where: { id: transaction.id } });
    return reply.status(204).send();
  });
}
