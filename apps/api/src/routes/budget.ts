import { monthQuerySchema, type BudgetStatusResponse } from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith } from '../lib/http';
import { loadBudgetStatus } from '../services/budget';

export async function budgetRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', app.requireAuth);

  // GET /api/v1/budget/status?month=YYYY-MM
  app.get('/budget/status', async (request, reply) => {
    const userId = request.auth!.user.id;
    const query = parseWith(monthQuerySchema, request.query);
    const body: BudgetStatusResponse = await loadBudgetStatus(app.prisma, userId, query.month);
    return reply.send(body);
  });
}
