import type { Prisma } from '@prisma/client';
import {
  contributionCreateSchema,
  goalCreateSchema,
  goalStatusSchema,
  goalUpdateSchema,
  isoDateToUtcDate,
  monthKeyOf,
  todayInSantoDomingo,
  type GoalDTO,
} from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { badRequest, notFound } from '../errors';
import { normalizeNote, parseWith, routeParam } from '../lib/http';
import { toGoalDTO, type GoalWithContributions } from '../lib/mappers';

const goalsQuerySchema = z.object({
  status: goalStatusSchema.optional(),
});

const goalInclude = {
  contributions: { orderBy: [{ date: 'desc' }, { createdAt: 'desc' }] },
} satisfies Prisma.GoalInclude;

function currentMonthContext(): { today: string; month: string } {
  const today = todayInSantoDomingo();
  return { today, month: monthKeyOf(today) };
}

export async function goalsRoutes(app: FastifyInstance): Promise<void> {
  const { prisma } = app;
  app.addHook('preHandler', app.requireAuth);

  async function findOwned(userId: string, id: string): Promise<GoalWithContributions> {
    const goal = await prisma.goal.findFirst({
      where: { id, userId },
      include: goalInclude,
    });
    if (!goal) throw notFound('Meta no encontrada', 'GOAL_NOT_FOUND');
    return goal;
  }

  // GET /api/v1/goals
  app.get('/goals', async (request, reply) => {
    const userId = request.auth!.user.id;
    const query = parseWith(goalsQuerySchema, request.query);
    const goals = await prisma.goal.findMany({
      where: { userId, status: query.status ?? { not: 'ARCHIVED' } },
      include: goalInclude,
      orderBy: [{ createdAt: 'asc' }],
    });
    const { today, month } = currentMonthContext();
    const body: GoalDTO[] = goals.map((goal) => toGoalDTO(goal, { today, month }));
    return reply.send(body);
  });

  // POST /api/v1/goals
  app.post('/goals', async (request, reply) => {
    const userId = request.auth!.user.id;
    const input = parseWith(goalCreateSchema, request.body);
    const created = await prisma.goal.create({
      data: {
        userId,
        name: input.name,
        targetCents: input.targetCents,
        deadline: input.deadline ? isoDateToUtcDate(input.deadline) : null,
        icon: input.icon,
      },
      include: goalInclude,
    });
    const { today, month } = currentMonthContext();
    return reply.status(201).send(toGoalDTO(created, { today, month }));
  });

  // GET /api/v1/goals/:id
  app.get('/goals/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const goal = await findOwned(userId, id);
    const { today, month } = currentMonthContext();
    return reply.send(toGoalDTO(goal, { today, month }));
  });

  // PATCH /api/v1/goals/:id
  app.patch('/goals/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const existing = await findOwned(userId, id);
    const input = parseWith(goalUpdateSchema, request.body);

    const savedCents = existing.contributions.reduce((sum, c) => sum + c.amountCents, 0);
    const nextTarget = input.targetCents ?? existing.targetCents;

    let status = input.status ?? existing.status;
    if (input.status === undefined) {
      // Mantener el estado coherente con lo ahorrado si cambia la meta.
      if (existing.status === 'ACTIVE' && savedCents > 0 && savedCents >= nextTarget) {
        status = 'COMPLETED';
      } else if (existing.status === 'COMPLETED' && savedCents < nextTarget) {
        status = 'ACTIVE';
      }
    }

    const updated = await prisma.goal.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.icon !== undefined ? { icon: input.icon } : {}),
        ...(input.targetCents !== undefined ? { targetCents: input.targetCents } : {}),
        ...(input.deadline !== undefined
          ? { deadline: input.deadline ? isoDateToUtcDate(input.deadline) : null }
          : {}),
        status,
      },
      include: goalInclude,
    });
    const { today, month } = currentMonthContext();
    return reply.send(toGoalDTO(updated, { today, month }));
  });

  // DELETE /api/v1/goals/:id
  app.delete('/goals/:id', async (request, reply) => {
    const userId = request.auth!.user.id;
    const id = routeParam(request.params, 'id');
    const goal = await findOwned(userId, id);
    await prisma.goal.delete({ where: { id: goal.id } });
    return reply.status(204).send();
  });

  // POST /api/v1/goals/:id/contributions
  app.post('/goals/:id/contributions', async (request, reply) => {
    const userId = request.auth!.user.id;
    const goalId = routeParam(request.params, 'id');
    const input = parseWith(contributionCreateSchema, request.body);
    const goal = await findOwned(userId, goalId);

    if (goal.status === 'ARCHIVED') {
      throw badRequest('No puedes aportar a una meta archivada', 'GOAL_ARCHIVED');
    }

    const savedCents =
      goal.contributions.reduce((sum, c) => sum + c.amountCents, 0) + input.amountCents;

    await prisma.$transaction(async (tx) => {
      await tx.goalContribution.create({
        data: {
          goalId: goal.id,
          amountCents: input.amountCents,
          date: isoDateToUtcDate(input.date),
          note: normalizeNote(input.note),
        },
      });
      // Al alcanzar la meta, la marcamos como completada automáticamente.
      if (goal.status === 'ACTIVE' && savedCents >= goal.targetCents) {
        await tx.goal.update({ where: { id: goal.id }, data: { status: 'COMPLETED' } });
      }
    });

    const updated = await prisma.goal.findUniqueOrThrow({
      where: { id: goal.id },
      include: goalInclude,
    });
    const { today, month } = currentMonthContext();
    return reply.status(201).send(toGoalDTO(updated, { today, month }));
  });

  // DELETE /api/v1/goals/:id/contributions/:contributionId
  app.delete('/goals/:id/contributions/:contributionId', async (request, reply) => {
    const userId = request.auth!.user.id;
    const goalId = routeParam(request.params, 'id');
    const contributionId = routeParam(request.params, 'contributionId');
    const goal = await findOwned(userId, goalId);

    const contribution = await prisma.goalContribution.findFirst({
      where: { id: contributionId, goalId: goal.id },
      select: { id: true },
    });
    if (!contribution) throw notFound('Aporte no encontrado', 'CONTRIBUTION_NOT_FOUND');

    await prisma.$transaction(async (tx) => {
      await tx.goalContribution.delete({ where: { id: contribution.id } });
      if (goal.status === 'COMPLETED') {
        const remaining = await tx.goalContribution.aggregate({
          where: { goalId: goal.id },
          _sum: { amountCents: true },
        });
        if ((remaining._sum.amountCents ?? 0) < goal.targetCents) {
          await tx.goal.update({ where: { id: goal.id }, data: { status: 'ACTIVE' } });
        }
      }
    });
    return reply.status(204).send();
  });
}
