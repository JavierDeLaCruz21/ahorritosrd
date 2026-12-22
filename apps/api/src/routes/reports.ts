import { reportsQuerySchema, type ReportResponse } from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { parseWith } from '../lib/http';
import { loadMonthlyReport } from '../services/budget';

export async function reportsRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', app.requireAuth);

  // GET /api/v1/reports/monthly?months=6&endMonth=YYYY-MM
  app.get('/reports/monthly', async (request, reply) => {
    const userId = request.auth!.user.id;
    const query = parseWith(reportsQuerySchema, request.query);
    const body: ReportResponse = await loadMonthlyReport(app.prisma, userId, {
      months: query.months,
      ...(query.endMonth ? { endMonth: query.endMonth } : {}),
    });
    return reply.send(body);
  });
}
