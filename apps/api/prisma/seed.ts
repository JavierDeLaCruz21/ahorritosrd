/**
 * Datos de demostración de AhorritosRD.
 *
 * Crea la cuenta demo@ahorritosrd.app / demo1234 (Ana Pérez, 25 años, vive sola en
 * Santo Domingo, ingreso neto RD$52,000 quincenal) con:
 *  - categorías por defecto + una categoría propia ("Gimnasio")
 *  - gastos fijos de necesidades y deudas
 *  - dos metas de ahorro (fondo de emergencia y viaje) con aportes
 *  - 6 meses de movimientos realistas (el mes en curso, hasta hoy)
 *
 * El seed es idempotente: borra y recrea la cuenta demo.
 *   pnpm db:seed
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { hash } from '@node-rs/argon2';
import { PrismaClient, type Bucket, type CategoryType } from '@prisma/client';
import {
  DEFAULT_CATEGORIES,
  addMonthsToMonthKey,
  dateInMonthClamped,
  daysInMonth,
  isoDateToUtcDate,
  monthKeyOf,
  parseISODate,
  parseMonthKey,
  todayInSantoDomingo,
} from '@ahorritosrd/shared';

const envPath = resolve(process.cwd(), '.env');
if (existsSync(envPath)) {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // Seguimos con las variables del entorno.
  }
}

const prisma = new PrismaClient();

const DEMO_EMAIL = 'demo@ahorritosrd.app';
const DEMO_PASSWORD = 'demo1234';
const DEMO_NAME = 'Ana Pérez';
const NET_INCOME_CENTS = 5_200_000; // RD$52,000 al mes
const HISTORY_MONTHS = 6;

interface FixedSeed {
  name: string;
  amountCents: number;
  categoryName: string;
  dueDay: number;
}

const FIXED_EXPENSES: FixedSeed[] = [
  { name: 'Alquiler', amountCents: 1_200_000, categoryName: 'Alquiler', dueDay: 1 },
  {
    name: 'Luz, agua e internet',
    amountCents: 250_000,
    categoryName: 'Servicios del hogar',
    dueDay: 20,
  },
  { name: 'Plan de datos', amountCents: 90_000, categoryName: 'Teléfono', dueDay: 18 },
  { name: 'Abono de transporte', amountCents: 170_000, categoryName: 'Transporte', dueDay: 1 },
  {
    name: 'Cuota de la tarjeta',
    amountCents: 180_000,
    categoryName: 'Cuota mínima de deudas',
    dueDay: 25,
  },
  { name: 'Streaming', amountCents: 80_000, categoryName: 'Streaming y suscripciones', dueDay: 5 },
  { name: 'Gimnasio', amountCents: 90_000, categoryName: 'Gimnasio', dueDay: 22 },
];

interface TxSeed {
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  date: string;
  categoryName: string;
  note: string | null;
  fixedName?: string;
}
interface ContributionSeed {
  goal: 'fondo' | 'viaje';
  amountCents: number;
  date: string;
  note: string;
}

// Variación mes a mes (índice = meses atrás; 0 = mes en curso).
const NEEDS_VARIATION = [1.0, 0.92, 1.06, 1.0, 1.08, 0.96];
const WANTS_VARIATION = [1.0, 0.95, 1.05, 0.9, 1.1, 1.0];

/** Redondea a pesos completos (múltiplos de 100 centavos). */
function roundToPesos(cents: number): number {
  return Math.round(cents / 100) * 100;
}

function buildMonth(params: { month: string; monthsAgo: number; todayDay: number }): {
  transactions: TxSeed[];
  contributions: ContributionSeed[];
} {
  const { month, monthsAgo } = params;
  const { year, month: monthNumber } = parseMonthKey(month);
  const lastDay = daysInMonth(year, monthNumber);
  const maxDay = monthsAgo === 0 ? params.todayDay : lastDay;
  const needsFactor = NEEDS_VARIATION[monthsAgo] ?? 1;
  const wantsFactor = WANTS_VARIATION[monthsAgo] ?? 1;

  const transactions: TxSeed[] = [];
  const contributions: ContributionSeed[] = [];

  function expense(
    day: number,
    categoryName: string,
    amountCents: number,
    note: string | null,
    fixedName?: string,
  ): void {
    if (day > maxDay) return;
    transactions.push({
      type: 'EXPENSE',
      amountCents,
      date: dateInMonthClamped(month, Math.min(day, lastDay)),
      categoryName,
      note,
      ...(fixedName ? { fixedName } : {}),
    });
  }
  function income(
    day: number,
    categoryName: string,
    amountCents: number,
    note: string | null,
  ): void {
    if (day > maxDay) return;
    transactions.push({
      type: 'INCOME',
      amountCents,
      date: dateInMonthClamped(month, Math.min(day, lastDay)),
      categoryName,
      note,
    });
  }

  // ── Ingresos: salario quincenal (15 y último día) ─────────────────────
  const halfIncome = NET_INCOME_CENTS / 2;
  income(15, 'Salario', halfIncome, 'Primera quincena');
  income(lastDay, 'Salario', halfIncome, 'Segunda quincena');

  // Un mes con ingreso extra por freelance (hace 2 meses).
  if (monthsAgo === 2) {
    income(22, 'Freelance', 350_000, 'Diseño de logo para cliente');
  }

  // ── Gastos fijos (se pagan en su fecha de vencimiento) ────────────────
  for (const fixed of FIXED_EXPENSES) {
    expense(fixed.dueDay, fixed.categoryName, fixed.amountCents, null, fixed.name);
  }

  // ── Necesidades variables ─────────────────────────────────────────────
  const groceries: [number, number, string][] = [
    [4, 135_000, 'Compra de la semana'],
    [11, 165_000, 'Supermercado'],
    [18, 150_000, 'Compra de la semana'],
    [26, 140_000, 'Supermercado'],
  ];
  for (const [day, base, note] of groceries) {
    expense(day, 'Supermercado', roundToPesos(base * needsFactor), note);
  }
  if (monthsAgo === 0) expense(10, 'Salud', 42_000, 'Farmacia');
  if (monthsAgo === 1) expense(9, 'Salud', 60_000, 'Consulta médica');
  if (monthsAgo === 3) expense(14, 'Salud', 85_000, 'Farmacia');
  if (monthsAgo === 4) expense(12, 'Transporte', 35_000, 'Taxi por lluvia');
  if (monthsAgo === 2) expense(8, 'Transporte', 28_000, 'Uber al trabajo');

  // ── Deudas variables ──────────────────────────────────────────────────
  const delivery: [number, number, string][] = [
    [6, 145_000, 'Delivery de comida'],
    [13, 120_000, 'Cena con amigos'],
    [20, 160_000, 'Pizza'],
    [27, 95_000, 'Delivery'],
  ];
  for (const [day, base, note] of delivery) {
    expense(day, 'Delivery y restaurantes', roundToPesos(base * wantsFactor), note);
  }
  const coffee: [number, number, string][] = [
    [3, 45_000, 'Café con leche y croissant'],
    [10, 38_000, 'Cafecito'],
    [17, 52_000, 'Brunch'],
    [24, 40_000, 'Café'],
  ];
  for (const [day, base, note] of coffee) {
    expense(day, 'Café y salidas', roundToPesos(base * wantsFactor), note);
  }
  expense(14, 'Ocio y entretenimiento', 180_000, 'Cine y salida');
  if (monthsAgo === 2) expense(21, 'Ropa y compras', 220_000, 'Zapatos nuevos');
  if (monthsAgo === 4) {
    expense(9, 'Ropa y compras', 240_000, 'Ropa de playa');
    expense(19, 'Viajes', 480_000, 'Fin de semana en Las Terrenas');
  }

  // ── Ahorro: aportes a metas en cada quincena ──────────────────────────
  // 20 % del ingreso del mes (incluido el extra de freelance cuando aplica).
  const totalSavings = 1_040_000 + (monthsAgo === 2 ? 70_000 : 0);
  const perPayday = totalSavings / 2;
  const travelPerPayday = 100_000;
  for (const [day, suffix] of [
    [15, 'Aporte quincenal'],
    [lastDay, 'Aporte fin de mes'],
  ] as const) {
    if (day > maxDay) continue;
    contributions.push({
      goal: 'fondo',
      amountCents: perPayday - travelPerPayday,
      date: dateInMonthClamped(month, day),
      note: suffix,
    });
    contributions.push({
      goal: 'viaje',
      amountCents: travelPerPayday,
      date: dateInMonthClamped(month, day),
      note: 'Ahorro para el viaje',
    });
  }

  return { transactions, contributions };
}

async function main(): Promise<void> {
  const today = todayInSantoDomingo();
  const todayParts = parseISODate(today);
  const currentMonth = monthKeyOf(today);
  const passwordHash = await hash(DEMO_PASSWORD);

  // ── Limpieza idempotente de la cuenta demo ────────────────────────────
  const existing = await prisma.user.findUnique({ where: { email: DEMO_EMAIL } });
  if (existing) {
    await prisma.$transaction([
      prisma.goalContribution.deleteMany({ where: { goal: { userId: existing.id } } }),
      prisma.goal.deleteMany({ where: { userId: existing.id } }),
      prisma.transaction.deleteMany({ where: { userId: existing.id } }),
      prisma.fixedExpense.deleteMany({ where: { userId: existing.id } }),
      prisma.category.deleteMany({ where: { userId: existing.id } }),
      prisma.session.deleteMany({ where: { userId: existing.id } }),
      prisma.profile.deleteMany({ where: { userId: existing.id } }),
      prisma.user.delete({ where: { id: existing.id } }),
    ]);
    console.log('[seed] Cuenta demo anterior eliminada.');
  }

  // ── Usuario + perfil ──────────────────────────────────────────────────
  const user = await prisma.user.create({
    data: {
      email: DEMO_EMAIL,
      name: DEMO_NAME,
      passwordHash,
      profile: {
        create: {
          monthlyNetIncomeCents: NET_INCOME_CENTS,
          incomeType: 'FIXED',
          frequency: 'SEMIMONTHLY',
          firstPayDay: 15,
          needsBps: 5000,
          wantsBps: 3000,
          savingsBps: 2000,
          ruleMode: 'STRICT',
          onboardingCompleted: true,
        },
      },
    },
  });

  // ── Categorías ────────────────────────────────────────────────────────
  const categoryIdByName = new Map<string, string>();
  const allCategories: {
    name: string;
    icon: string;
    type: CategoryType;
    bucket: Bucket | null;
    isSystem: boolean;
    sortOrder: number;
  }[] = [
    ...DEFAULT_CATEGORIES.map((category, index) => ({
      name: category.name,
      icon: category.icon,
      type: category.type as CategoryType,
      bucket: category.bucket as Bucket | null,
      isSystem: true,
      sortOrder: index,
    })),
    {
      name: 'Gimnasio',
      icon: 'dumbbell',
      type: 'EXPENSE',
      bucket: 'WANTS',
      isSystem: false,
      sortOrder: 100,
    },
  ];
  for (const category of allCategories) {
    const created = await prisma.category.create({
      data: { userId: user.id, ...category },
    });
    categoryIdByName.set(created.name, created.id);
  }

  // ── Gastos fijos ──────────────────────────────────────────────────────
  const fixedIdByName = new Map<string, string>();
  for (const fixed of FIXED_EXPENSES) {
    const categoryId = categoryIdByName.get(fixed.categoryName);
    if (!categoryId)
      throw new Error(`Categoría no encontrada para gasto fijo: ${fixed.categoryName}`);
    const created = await prisma.fixedExpense.create({
      data: {
        userId: user.id,
        name: fixed.name,
        amountCents: fixed.amountCents,
        categoryId,
        dueDay: fixed.dueDay,
        active: true,
      },
    });
    fixedIdByName.set(created.name, created.id);
  }

  // ── Metas de ahorro ───────────────────────────────────────────────────
  const emergencyTarget =
    FIXED_EXPENSES.filter(
      (f) => f.categoryName !== 'Gimnasio' && f.categoryName !== 'Streaming y suscripciones',
    ).reduce((sum, f) => sum + f.amountCents, 0) * 3; // 3 meses de necesidades fijas
  const travelDeadlineMonth = addMonthsToMonthKey(currentMonth, 8);
  const travelDeadline = `${travelDeadlineMonth}-15`;

  const emergencyGoal = await prisma.goal.create({
    data: {
      userId: user.id,
      name: 'Fondo de emergencia',
      icon: 'life-buoy',
      targetCents: emergencyTarget,
      deadline: null,
      status: 'ACTIVE',
      createdAt: isoDateToUtcDate(addMonthsToMonthKey(currentMonth, -(HISTORY_MONTHS - 1)) + '-01'),
    },
  });
  const travelGoal = await prisma.goal.create({
    data: {
      userId: user.id,
      name: 'Viaje a Punta Cana',
      icon: 'plane',
      targetCents: 1_500_000,
      deadline: isoDateToUtcDate(travelDeadline),
      status: 'ACTIVE',
      createdAt: isoDateToUtcDate(addMonthsToMonthKey(currentMonth, -(HISTORY_MONTHS - 1)) + '-01'),
    },
  });

  // ── Movimientos y aportes de los últimos 6 meses ──────────────────────
  const txData: {
    userId: string;
    type: 'INCOME' | 'EXPENSE';
    amountCents: number;
    date: Date;
    note: string | null;
    bucket: Bucket | null;
    categoryId: string;
    fixedExpenseId: string | null;
  }[] = [];
  const contributionData: { goalId: string; amountCents: number; date: Date; note: string }[] = [];

  for (let monthsAgo = HISTORY_MONTHS - 1; monthsAgo >= 0; monthsAgo -= 1) {
    const month = addMonthsToMonthKey(currentMonth, -monthsAgo);
    const { transactions, contributions } = buildMonth({
      month,
      monthsAgo,
      todayDay: todayParts.day,
    });

    for (const tx of transactions) {
      const categoryId = categoryIdByName.get(tx.categoryName);
      if (!categoryId) throw new Error(`Categoría no encontrada: ${tx.categoryName}`);
      const category = allCategories.find((c) => c.name === tx.categoryName);
      if (!category) throw new Error(`Categoría no encontrada: ${tx.categoryName}`);
      const fixedExpenseId = tx.fixedName ? (fixedIdByName.get(tx.fixedName) ?? null) : null;
      txData.push({
        userId: user.id,
        type: tx.type,
        amountCents: tx.amountCents,
        date: isoDateToUtcDate(tx.date),
        note: tx.note,
        bucket: tx.type === 'EXPENSE' ? category.bucket : null,
        categoryId,
        fixedExpenseId,
      });
    }

    for (const contribution of contributions) {
      contributionData.push({
        goalId: contribution.goal === 'fondo' ? emergencyGoal.id : travelGoal.id,
        amountCents: contribution.amountCents,
        date: isoDateToUtcDate(contribution.date),
        note: contribution.note,
      });
    }
  }

  await prisma.transaction.createMany({ data: txData });
  await prisma.goalContribution.createMany({ data: contributionData });

  // Si alguna meta ya alcanzó su objetivo con el historial, marcarla completada.
  for (const goal of [emergencyGoal, travelGoal]) {
    const saved = contributionData
      .filter((c) => c.goalId === goal.id)
      .reduce((sum, c) => sum + c.amountCents, 0);
    if (saved >= goal.targetCents) {
      await prisma.goal.update({ where: { id: goal.id }, data: { status: 'COMPLETED' } });
    }
  }

  console.log('[seed] Cuenta demo creada:');
  console.log(`       correo:     ${DEMO_EMAIL}`);
  console.log(`       contraseña: ${DEMO_PASSWORD}`);
  console.log(
    `       movimientos: ${txData.length} · aportes: ${contributionData.length} · gastos fijos: ${FIXED_EXPENSES.length}`,
  );
  console.log(
    `       fondo de emergencia objetivo: RD$ ${(emergencyTarget / 100).toLocaleString('en-US')}`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('[seed] Error:', error);
    process.exitCode = 1;
  })
  .finally(() => {
    void prisma.$disconnect();
  });
