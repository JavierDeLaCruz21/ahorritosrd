import type { Prisma } from '@prisma/client';
import {
  DEFAULT_RULE,
  areRulesEqual,
  isoDateToUtcDate,
  onboardingCompleteSchema,
  profileUpdateSchema,
  todayInSantoDomingo,
  type SessionResponse,
} from '@ahorritosrd/shared';
import type { FastifyInstance } from 'fastify';
import { badRequest, notFound } from '../errors';
import { parseWith } from '../lib/http';
import { buildSessionResponse } from '../lib/session';

export async function profileRoutes(app: FastifyInstance): Promise<void> {
  const { prisma } = app;
  app.addHook('preHandler', app.requireAuth);

  // GET /api/v1/profile
  app.get('/profile', async (request, reply) => {
    return reply.send(await buildSessionResponse(prisma, request.auth!.user.id));
  });

  // PATCH /api/v1/profile
  app.patch('/profile', async (request, reply) => {
    const userId = request.auth!.user.id;
    const input = parseWith(profileUpdateSchema, request.body);
    const body: SessionResponse = await prisma.$transaction(async (tx) => {
      if (input.name !== undefined) {
        await tx.user.update({ where: { id: userId }, data: { name: input.name } });
      }

      const profileData: Prisma.ProfileUpdateInput = {};
      if (input.monthlyNetIncomeCents !== undefined) {
        profileData.monthlyNetIncomeCents = input.monthlyNetIncomeCents;
      }
      if (input.incomeType !== undefined) profileData.incomeType = input.incomeType;
      if (input.frequency !== undefined) profileData.frequency = input.frequency;
      if (input.firstPayDay !== undefined) profileData.firstPayDay = input.firstPayDay;
      if (input.rule !== undefined) {
        profileData.needsBps = input.rule.needsBps;
        profileData.wantsBps = input.rule.wantsBps;
        profileData.savingsBps = input.rule.savingsBps;
        // La regla estricta 50/30/20 se marca como STRICT; cualquier otra, ADJUSTED.
        profileData.ruleMode = areRulesEqual(input.rule, DEFAULT_RULE) ? 'STRICT' : 'ADJUSTED';
      }
      if (input.ruleMode !== undefined) profileData.ruleMode = input.ruleMode;

      await tx.profile.upsert({
        where: { userId },
        create: {
          userId,
          monthlyNetIncomeCents: input.monthlyNetIncomeCents ?? 0,
          incomeType: input.incomeType ?? 'FIXED',
          frequency: input.frequency ?? 'SEMIMONTHLY',
          firstPayDay: input.firstPayDay ?? 15,
          needsBps: input.rule?.needsBps ?? DEFAULT_RULE.needsBps,
          wantsBps: input.rule?.wantsBps ?? DEFAULT_RULE.wantsBps,
          savingsBps: input.rule?.savingsBps ?? DEFAULT_RULE.savingsBps,
          ruleMode:
            input.ruleMode ??
            (input.rule && !areRulesEqual(input.rule, DEFAULT_RULE) ? 'ADJUSTED' : 'STRICT'),
        },
        update: profileData,
      });

      return buildSessionResponse(tx, userId);
    });
    return reply.send(body);
  });

  // POST /api/v1/onboarding/complete
  app.post('/onboarding/complete', async (request, reply) => {
    const userId = request.auth!.user.id;
    const input = parseWith(onboardingCompleteSchema, request.body);

    await prisma.$transaction(async (tx) => {
      if (input.profile.name !== undefined) {
        await tx.user.update({ where: { id: userId }, data: { name: input.profile.name } });
      }

      const profileData = {
        monthlyNetIncomeCents: input.profile.monthlyNetIncomeCents,
        incomeType: input.profile.incomeType,
        frequency: input.profile.frequency,
        firstPayDay: input.profile.firstPayDay,
        needsBps: input.profile.rule.needsBps,
        wantsBps: input.profile.rule.wantsBps,
        savingsBps: input.profile.rule.savingsBps,
        ruleMode: input.profile.ruleMode,
        onboardingCompleted: true,
      };
      await tx.profile.upsert({
        where: { userId },
        create: { userId, ...profileData },
        update: profileData,
      });

      if (input.fixedExpenses.length > 0) {
        const categoryIds = [...new Set(input.fixedExpenses.map((fixed) => fixed.categoryId))];
        const categories = await tx.category.findMany({
          where: { id: { in: categoryIds }, userId },
        });
        const byId = new Map(categories.map((category) => [category.id, category]));
        for (const fixed of input.fixedExpenses) {
          const category = byId.get(fixed.categoryId);
          if (!category || category.type !== 'EXPENSE') {
            throw badRequest(
              `Categoría inválida para el gasto fijo "${fixed.name}"`,
              'INVALID_CATEGORY',
            );
          }
        }
        await tx.fixedExpense.createMany({
          data: input.fixedExpenses.map((fixed) => ({
            userId,
            name: fixed.name,
            amountCents: fixed.amountCents,
            categoryId: fixed.categoryId,
            dueDay: fixed.dueDay,
            active: true,
          })),
        });
      }

      if (input.goal) {
        const isEmergency = input.goal.name.toLowerCase().includes('emergencia');
        const initialCents = input.goal.initialContributionCents ?? 0;
        await tx.goal.create({
          data: {
            userId,
            name: input.goal.name,
            targetCents: input.goal.targetCents,
            deadline: input.goal.deadline ? isoDateToUtcDate(input.goal.deadline) : null,
            icon: isEmergency ? 'life-buoy' : 'piggy-bank',
            status:
              initialCents > 0 && initialCents >= input.goal.targetCents ? 'COMPLETED' : 'ACTIVE',
            ...(initialCents > 0
              ? {
                  contributions: {
                    create: {
                      amountCents: initialCents,
                      date: isoDateToUtcDate(todayInSantoDomingo()),
                      note: 'Ahorro previo al registrarte',
                      isInitial: true,
                    },
                  },
                }
              : {}),
          },
        });
      }
    });

    const profile = await prisma.profile.findUnique({ where: { userId } });
    if (!profile) throw notFound('Perfil no encontrado', 'PROFILE_NOT_FOUND');
    return reply.send(await buildSessionResponse(prisma, userId));
  });
}
