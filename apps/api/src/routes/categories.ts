import type { Category } from '@prisma/client';
import {
  categoryCreateSchema,
  categoryUpdateSchema,
  isoDateToUtcDate,
  monthRange,
  monthSchema,
  type CategoryDTO,
} from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, conflict, notFound } from '../errors';
import { parseWith, routeParam } from '../lib/http';
import { toCategoryDTO } from '../lib/mappers';

const categoriesQuerySchema = z.object({
  month: monthSchema.optional(),
});

export async function categoriesRoutes(app: FastifyInstance): Promise<void> {
  const { prisma } = app;
  app.addHook('preHandler', app.requireAuth);

  async function findOwned(userId: string, id: string): Promise<Category> {
    const category = await prisma.category.findFirst({ where: { id, userId } });
    if (!category) throw notFound('Categoría no encontrada', 'CATEGORY_NOT_FOUND');
    return category;
  }

  async function assertNameAvailable(
    userId: string,
    type: Category['type'],
    name: string,
    excludeId?: string,
  ): Promise<void> {
    const duplicate = await prisma.category.findFirst({
      where: {
        userId,
        type,
        name: { equals: name, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (duplicate) throw conflict('Ya tienes una categoría con ese nombre', 'CATEGORY_EXISTS');
  }

  // GET /api/v1/categories?month=YYYY-MM
  app.get('/categories', async (request, reply) => {
    const userId = request.auth!.user.id;
    const query = parseWith(categoriesQuerySchema, request.query);

    const categories = await prisma.category.findMany({
      where: { userId },
      orderBy: [{ type: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
    });

    let spentByCategory = new Map<string, number>();
    if (query.month) {
      const { start, end } = monthRange(query.month);
      const grouped = await prisma.transaction.groupBy({
        by: ['categoryId'],
        where: {
          userId,
          type: 'EXPENSE',
          date: { gte: isoDateToUtcDate(start), lte: isoDateToUtcDate(end) },
        },
        _sum: { amountCents: true },
      });
      spentByCategory = new Map(grouped.map((row) => [row.categoryId, row._sum.amountCents ?? 0]));
    }

    const body: CategoryDTO[] = categories.map((category) =>
      toCategoryDTO(
        category,
        query.month && category.type === 'EXPENSE'
          ? (spentByCategory.get(category.id) ?? 0)
          : undefined,
      ),
    );
    return reply.send(body);
  });

  // POST /api/v1/categories
  app.post('/categories', async (request, reply) => {
    const userId = request.auth!.user.id;
    const input = parseWith(categoryCreateSchema, request.body);

    const bucket = input.type === 'EXPENSE' ? (input.bucket ?? null) : null;
    if (input.type === 'EXPENSE' && !bucket) {
      throw badRequest('Elige el sobre al que pertenece la categoría', 'INVALID_BUCKET');
    }
    await assertNameAvailable(userId, input.type, input.name);

    const last = await prisma.category.findFirst({
      where: { userId, type: input.type },
      orderBy: { sortOrder: 'desc' },
      select: { sortOrder: true },
    });

    const created = await prisma.category.create({
      data: {
        userId,
        name: input.name,
        type: input.type,
        bucket,
        icon: input.icon,
        isSystem: false,
        sortOrder: (last?.sortOrder ?? -1) + 1,
      },
    });
    return reply.status(201).send(toCategoryDTO(created));
  });

  // PATCH /api/v1/categories/:id
  app.patch('/categories/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const input = parseWith(categoryUpdateSchema, request.body);
    const category = await findOwned(userId, id);

    if (input.bucket !== undefined && category.type === 'INCOME') {
      throw badRequest('Las categorías de ingreso no pertenecen a un sobre', 'INVALID_BUCKET');
    }
    if (input.name !== undefined && input.name !== category.name) {
      await assertNameAvailable(userId, category.type, input.name, category.id);
    }

    const updated = await prisma.category.update({
      where: { id: category.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.bucket !== undefined ? { bucket: input.bucket } : {}),
      },
    });
    return reply.send(toCategoryDTO(updated));
  });

  // DELETE /api/v1/categories/:id
  app.delete('/categories/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const category = await findOwned(userId, id);

    const [transactions, fixedExpenses] = await Promise.all([
      prisma.transaction.count({ where: { categoryId: category.id } }),
      prisma.fixedExpense.count({ where: { categoryId: category.id } }),
    ]);
    if (transactions > 0 || fixedExpenses > 0) {
      throw conflict(
        'No puedes eliminar una categoría que tiene movimientos o gastos fijos asociados',
        'CATEGORY_IN_USE',
      );
    }

    await prisma.category.delete({ where: { id: category.id } });
    return reply.status(204).send();
  });
}
