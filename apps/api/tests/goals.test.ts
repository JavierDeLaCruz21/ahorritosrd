import {
  addMonthsToMonthKey,
  dateInMonthClamped,
  monthKeyOf,
  suggestedMonthlyContribution,
  todayInSantoDomingo,
  type ApiErrorBody,
  type GoalDTO,
} from '@ahorritosrd/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestApp,
  contribute,
  createGoal,
  createTestApp,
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

const today = (): string => todayInSantoDomingo();

async function request(
  cookie: string | null,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  payload?: unknown,
): Promise<{ statusCode: number; body: GoalDTO & GoalDTO[] & ApiErrorBody }> {
  const res = await ctx.app.inject({
    method,
    url: `/api/v1${url}`,
    ...(payload !== undefined ? { payload: payload as Record<string, unknown> } : {}),
    ...(cookie ? auth(cookie) : {}),
  });
  return {
    statusCode: res.statusCode,
    body: res.statusCode === 204 ? (undefined as never) : res.json(),
  };
}

describe('CRUD de metas de ahorro', () => {
  it('exige sesión en todas las rutas de metas', async () => {
    const calls = [
      { method: 'GET' as const, url: '/api/v1/goals' },
      { method: 'POST' as const, url: '/api/v1/goals', payload: {} },
      { method: 'GET' as const, url: '/api/v1/goals/abc' },
      { method: 'PATCH' as const, url: '/api/v1/goals/abc', payload: {} },
      { method: 'DELETE' as const, url: '/api/v1/goals/abc' },
      { method: 'POST' as const, url: '/api/v1/goals/abc/contributions', payload: {} },
      { method: 'DELETE' as const, url: '/api/v1/goals/abc/contributions/def' },
    ];
    for (const call of calls) {
      const res = await ctx.app.inject(call);
      expect(res.statusCode).toBe(401);
      expect((res.json() as ApiErrorBody).error.code).toBe('UNAUTHORIZED');
    }
  });

  it('crea una meta con valores por defecto y calcula el aporte mensual sugerido si tiene fecha límite', async () => {
    const user = await registerUser(ctx.app);

    const simple = await request(user.cookie, 'POST', '/goals', {
      name: '  Fondo de emergencia  ',
      targetCents: 4_500_000,
    });
    expect(simple.statusCode).toBe(201);
    expect(simple.body).toMatchObject({
      name: 'Fondo de emergencia',
      icon: 'piggy-bank',
      targetCents: 4_500_000,
      deadline: null,
      status: 'ACTIVE',
      savedCents: 0,
      remainingCents: 4_500_000,
      pct: 0,
      suggestedMonthlyCents: null,
      contributedThisMonthCents: 0,
      contributions: [],
    });
    expect(typeof simple.body.id).toBe('string');
    expect(Number.isNaN(Date.parse(simple.body.createdAt))).toBe(false);

    const deadline = dateInMonthClamped(addMonthsToMonthKey(monthKeyOf(today()), 6), 15);
    const planned = await request(user.cookie, 'POST', '/goals', {
      name: 'Viaje a Punta Cana',
      targetCents: 1_500_000,
      deadline,
      icon: 'plane',
    });
    expect(planned.statusCode).toBe(201);
    expect(planned.body).toMatchObject({ name: 'Viaje a Punta Cana', icon: 'plane', deadline });
    expect(planned.body.suggestedMonthlyCents).toBe(
      suggestedMonthlyContribution(1_500_000, deadline, today()),
    );
    expect(planned.body.suggestedMonthlyCents).toBeGreaterThan(0);
    expect(planned.body.suggestedMonthlyCents).toBeLessThan(1_500_000);
  });

  it('valida nombre, meta y fecha límite', async () => {
    const user = await registerUser(ctx.app);
    const invalidPayloads: Record<string, unknown>[] = [
      { name: 'A', targetCents: 100_000 },
      { name: 'Meta', targetCents: 0 },
      { name: 'Meta', targetCents: -100 },
      { name: 'Meta', targetCents: 12.5 },
      { name: 'Meta', targetCents: 100_000, deadline: '2026-02-30' },
      { name: 'Meta', targetCents: 100_000, deadline: 'mañana' },
      {},
    ];
    for (const payload of invalidPayloads) {
      const res = await request(user.cookie, 'POST', '/goals', payload);
      expect(res.statusCode).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await ctx.prisma.goal.count()).toBe(0);
  });

  it('lista las metas activas y completadas (excluye archivadas salvo que se pidan) y aísla por usuario', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);

    const emergency = await createGoal(ctx.app, ana.cookie, {
      name: 'Fondo de emergencia',
      targetCents: 3_000_000,
    });
    const trip = await createGoal(ctx.app, ana.cookie, {
      name: 'Viaje',
      targetCents: 500_000,
      deadline: null,
    });
    const bike = await createGoal(ctx.app, ana.cookie, {
      name: 'Bicicleta',
      targetCents: 2_000_000,
    });
    await contribute(ctx.app, ana.cookie, trip.id, { amountCents: 500_000, date: today() }); // se completa
    await request(ana.cookie, 'PATCH', `/goals/${bike.id}`, { status: 'ARCHIVED' });
    await createGoal(ctx.app, beto.cookie, { name: 'Meta de Beto', targetCents: 100_000 });

    const all = await request(ana.cookie, 'GET', '/goals');
    expect(all.statusCode).toBe(200);
    expect((all.body as unknown as GoalDTO[]).map((g) => g.name)).toEqual([
      'Fondo de emergencia',
      'Viaje',
    ]);

    const active = await request(ana.cookie, 'GET', '/goals?status=ACTIVE');
    expect((active.body as unknown as GoalDTO[]).map((g) => g.id)).toEqual([emergency.id]);

    const completed = await request(ana.cookie, 'GET', '/goals?status=COMPLETED');
    expect((completed.body as unknown as GoalDTO[]).map((g) => g.id)).toEqual([trip.id]);

    const archived = await request(ana.cookie, 'GET', '/goals?status=ARCHIVED');
    expect((archived.body as unknown as GoalDTO[]).map((g) => g.id)).toEqual([bike.id]);

    const invalidFilter = await request(ana.cookie, 'GET', '/goals?status=OTRO');
    expect(invalidFilter.statusCode).toBe(400);

    const betoGoals = await request(beto.cookie, 'GET', '/goals');
    expect((betoGoals.body as unknown as GoalDTO[]).map((g) => g.name)).toEqual(['Meta de Beto']);

    // GET individual y aislamiento.
    const one = await request(ana.cookie, 'GET', `/goals/${emergency.id}`);
    expect(one.statusCode).toBe(200);
    expect(one.body.id).toBe(emergency.id);

    const foreignGet = await request(beto.cookie, 'GET', `/goals/${emergency.id}`);
    expect(foreignGet.statusCode).toBe(404);
    expect(foreignGet.body.error.code).toBe('GOAL_NOT_FOUND');

    const foreignPatch = await request(beto.cookie, 'PATCH', `/goals/${emergency.id}`, {
      name: 'Hackeada',
    });
    expect(foreignPatch.statusCode).toBe(404);
    expect(foreignPatch.body.error.code).toBe('GOAL_NOT_FOUND');

    const foreignDelete = await request(beto.cookie, 'DELETE', `/goals/${emergency.id}`);
    expect(foreignDelete.statusCode).toBe(404);

    const foreignContribution = await request(
      beto.cookie,
      'POST',
      `/goals/${emergency.id}/contributions`,
      {
        amountCents: 100_000,
        date: today(),
      },
    );
    expect(foreignContribution.statusCode).toBe(404);

    expect(await ctx.prisma.goal.count({ where: { userId: ana.userId } })).toBe(3);
    expect(await ctx.prisma.goalContribution.count({ where: { goalId: emergency.id } })).toBe(0);
  });

  it('PATCH edita nombre, icono, meta y fecha límite; mantiene el estado coherente con lo ahorrado', async () => {
    const user = await registerUser(ctx.app);
    const goal = await createGoal(ctx.app, user.cookie, { name: 'Viaje', targetCents: 1_000_000 });
    await contribute(ctx.app, user.cookie, goal.id, { amountCents: 300_000, date: today() });

    const edited = await request(user.cookie, 'PATCH', `/goals/${goal.id}`, {
      name: 'Viaje a Samaná',
      icon: 'palmtree',
      targetCents: 800_000,
      deadline: '2027-06-15',
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.body).toMatchObject({
      id: goal.id,
      name: 'Viaje a Samaná',
      icon: 'palmtree',
      targetCents: 800_000,
      deadline: '2027-06-15',
      status: 'ACTIVE',
      savedCents: 300_000,
      remainingCents: 500_000,
      pct: 37.5,
    });
    expect(edited.body.suggestedMonthlyCents).not.toBeNull();

    // Bajar la meta por debajo de lo ahorrado la completa automáticamente.
    const lowered = await request(user.cookie, 'PATCH', `/goals/${goal.id}`, {
      targetCents: 300_000,
    });
    expect(lowered.body).toMatchObject({
      status: 'COMPLETED',
      savedCents: 300_000,
      remainingCents: 0,
      pct: 100,
      suggestedMonthlyCents: null,
    });

    // Subir la meta por encima de lo ahorrado la devuelve a activa.
    const raised = await request(user.cookie, 'PATCH', `/goals/${goal.id}`, {
      targetCents: 900_000,
      deadline: null,
    });
    expect(raised.body).toMatchObject({
      status: 'ACTIVE',
      targetCents: 900_000,
      deadline: null,
      remainingCents: 600_000,
      suggestedMonthlyCents: null,
    });

    // Una meta sin ahorros no se completa aunque la meta baje (caso borde).
    const empty = await createGoal(ctx.app, user.cookie, { name: 'Vacía', targetCents: 100_000 });
    const emptyPatched = await request(user.cookie, 'PATCH', `/goals/${empty.id}`, {
      targetCents: 100_000,
    });
    expect(emptyPatched.body.status).toBe('ACTIVE');

    const invalid = await request(user.cookie, 'PATCH', `/goals/${goal.id}`, {
      targetCents: 0,
      status: 'OTRO',
    });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('archivar impide aportar; reactivar lo permite; borrar elimina también sus aportes', async () => {
    const user = await registerUser(ctx.app);
    const goal = await createGoal(ctx.app, user.cookie, {
      name: 'Bicicleta',
      targetCents: 1_000_000,
    });
    await contribute(ctx.app, user.cookie, goal.id, { amountCents: 100_000, date: today() });

    const archived = await request(user.cookie, 'PATCH', `/goals/${goal.id}`, {
      status: 'ARCHIVED',
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.body.status).toBe('ARCHIVED');

    const blocked = await request(user.cookie, 'POST', `/goals/${goal.id}/contributions`, {
      amountCents: 50_000,
      date: today(),
    });
    expect(blocked.statusCode).toBe(400);
    expect(blocked.body.error.code).toBe('GOAL_ARCHIVED');

    const reactivated = await request(user.cookie, 'PATCH', `/goals/${goal.id}`, {
      status: 'ACTIVE',
    });
    expect(reactivated.body.status).toBe('ACTIVE');
    const allowed = await request(user.cookie, 'POST', `/goals/${goal.id}/contributions`, {
      amountCents: 50_000,
      date: today(),
    });
    expect(allowed.statusCode).toBe(201);
    expect(allowed.body.savedCents).toBe(150_000);

    const removed = await request(user.cookie, 'DELETE', `/goals/${goal.id}`);
    expect(removed.statusCode).toBe(204);
    expect(await ctx.prisma.goal.findUnique({ where: { id: goal.id } })).toBeNull();
    expect(await ctx.prisma.goalContribution.count({ where: { goalId: goal.id } })).toBe(0);

    const after = await request(user.cookie, 'GET', `/goals/${goal.id}`);
    expect(after.statusCode).toBe(404);
    expect(after.body.error.code).toBe('GOAL_NOT_FOUND');
  });
});

describe('aportes a metas', () => {
  it('registra aportes, calcula el progreso y completa la meta automáticamente al alcanzarla', async () => {
    const user = await registerUser(ctx.app);
    const goal = await createGoal(ctx.app, user.cookie, { name: 'Laptop', targetCents: 1_000_000 });

    const first = await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 400_000,
      date: today(),
      note: '  Primer aporte  ',
    });
    expect(first).toMatchObject({
      id: goal.id,
      status: 'ACTIVE',
      savedCents: 400_000,
      remainingCents: 600_000,
      pct: 40,
      contributedThisMonthCents: 400_000,
    });
    expect(first.contributions).toHaveLength(1);
    expect(first.contributions[0]).toMatchObject({
      goalId: goal.id,
      amountCents: 400_000,
      date: today(),
      note: 'Primer aporte',
    });

    // Aporte en otro mes: no cuenta para el mes en curso.
    const pastMonth = addMonthsToMonthKey(monthKeyOf(today()), -1);
    const second = await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 200_000,
      date: dateInMonthClamped(pastMonth, 10),
    });
    expect(second).toMatchObject({
      status: 'ACTIVE',
      savedCents: 600_000,
      remainingCents: 400_000,
      pct: 60,
      contributedThisMonthCents: 400_000,
    });
    // Aportes ordenados del más reciente al más antiguo.
    expect(second.contributions.map((c) => c.date)).toEqual([
      today(),
      dateInMonthClamped(pastMonth, 10),
    ]);

    // El que completa la meta la deja COMPLETED.
    const third = await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 400_000,
      date: today(),
    });
    expect(third).toMatchObject({
      status: 'COMPLETED',
      savedCents: 1_000_000,
      remainingCents: 0,
      pct: 100,
      suggestedMonthlyCents: null,
      contributedThisMonthCents: 800_000,
    });
    expect(await ctx.prisma.goal.findUniqueOrThrow({ where: { id: goal.id } })).toMatchObject({
      status: 'COMPLETED',
    });

    // Se puede seguir aportando a una meta completada (p. ej. un extra); sigue completada.
    const extra = await contribute(ctx.app, user.cookie, goal.id, {
      amountCents: 50_000,
      date: today(),
    });
    expect(extra).toMatchObject({
      status: 'COMPLETED',
      savedCents: 1_050_000,
      remainingCents: 0,
      pct: 105,
    });
  });

  it('valida los aportes (monto, fecha, nota) y el id de la meta', async () => {
    const user = await registerUser(ctx.app);
    const goal = await createGoal(ctx.app, user.cookie, { name: 'Laptop', targetCents: 1_000_000 });

    for (const payload of [
      { amountCents: 0, date: today() },
      { amountCents: -10, date: today() },
      { amountCents: 10.5, date: today() },
      { amountCents: 100_000, date: '2026-02-30' },
      { amountCents: 100_000, date: today(), note: 'x'.repeat(161) },
      { amountCents: 100_000 },
      {},
    ]) {
      const res = await request(user.cookie, 'POST', `/goals/${goal.id}/contributions`, payload);
      expect(res.statusCode).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await ctx.prisma.goalContribution.count()).toBe(0);

    const missing = await request(user.cookie, 'POST', '/goals/no-existe/contributions', {
      amountCents: 100_000,
      date: today(),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.body.error.code).toBe('GOAL_NOT_FOUND');
  });

  it('al borrar un aporte reabre la meta si queda por debajo de la meta y respeta los aportes ajenos', async () => {
    const ana = await registerUser(ctx.app);
    const beto = await registerUser(ctx.app);
    const goal = await createGoal(ctx.app, ana.cookie, { name: 'Laptop', targetCents: 500_000 });
    const otherGoal = await createGoal(ctx.app, ana.cookie, {
      name: 'Teléfono',
      targetCents: 500_000,
    });

    const first = await contribute(ctx.app, ana.cookie, goal.id, {
      amountCents: 300_000,
      date: today(),
    });
    const second = await contribute(ctx.app, ana.cookie, goal.id, {
      amountCents: 250_000,
      date: today(),
    });
    expect(second.status).toBe('COMPLETED');
    const otherContribution = await contribute(ctx.app, ana.cookie, otherGoal.id, {
      amountCents: 100_000,
      date: today(),
    });

    const contributionA = first.contributions.find((c) => c.amountCents === 300_000)!;
    const contributionB = second.contributions.find((c) => c.amountCents === 250_000)!;

    // La meta estaba completada con 550,000; al borrar el aporte de 300,000 quedan 250,000 y vuelve a ACTIVE.
    const removeBig = await request(
      ana.cookie,
      'DELETE',
      `/goals/${goal.id}/contributions/${contributionA.id}`,
    );
    expect(removeBig.statusCode).toBe(204);
    expect(
      await ctx.prisma.goalContribution.findUnique({ where: { id: contributionA.id } }),
    ).toBeNull();
    const reopened = await request(ana.cookie, 'GET', `/goals/${goal.id}`);
    expect(reopened.body).toMatchObject({
      status: 'ACTIVE',
      savedCents: 250_000,
      remainingCents: 250_000,
      pct: 50,
    });

    // Aporte de otra meta por ruta equivocada → 404 CONTRIBUTION_NOT_FOUND.
    const mismatched = await request(
      ana.cookie,
      'DELETE',
      `/goals/${goal.id}/contributions/${otherContribution.contributions[0]!.id}`,
    );
    expect(mismatched.statusCode).toBe(404);
    expect(mismatched.body.error.code).toBe('CONTRIBUTION_NOT_FOUND');

    // Otra persona no puede borrar aportes.
    const foreign = await request(
      beto.cookie,
      'DELETE',
      `/goals/${goal.id}/contributions/${contributionB.id}`,
    );
    expect(foreign.statusCode).toBe(404);
    expect(foreign.body.error.code).toBe('GOAL_NOT_FOUND');
    expect(
      await ctx.prisma.goalContribution.findUnique({ where: { id: contributionB.id } }),
    ).not.toBeNull();

    // Borrar el último aporte deja la meta en 0 y activa.
    const removeLast = await request(
      ana.cookie,
      'DELETE',
      `/goals/${goal.id}/contributions/${contributionB.id}`,
    );
    expect(removeLast.statusCode).toBe(204);
    const empty = await request(ana.cookie, 'GET', `/goals/${goal.id}`);
    expect(empty.body).toMatchObject({
      status: 'ACTIVE',
      savedCents: 0,
      remainingCents: 500_000,
      pct: 0,
      contributions: [],
    });

    // Un aporte que ya no existe → 404.
    const again = await request(
      ana.cookie,
      'DELETE',
      `/goals/${goal.id}/contributions/${contributionB.id}`,
    );
    expect(again.statusCode).toBe(404);
    expect(again.body.error.code).toBe('CONTRIBUTION_NOT_FOUND');
  });
});
