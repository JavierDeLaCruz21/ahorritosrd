import { z } from 'zod';
import { isValidISODate, isValidMonthKey } from './dates';
import { MAX_AMOUNT_CENTS } from './money';
import { isValidRule } from './rule';

// ── Primitivos ────────────────────────────────────────────────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const idSchema = z.string().min(1).max(64);

export const emailSchema = z
  .string()
  .trim()
  .min(5, 'Correo inválido')
  .max(254, 'Correo demasiado largo')
  .regex(EMAIL_RE, 'Correo inválido');

export const isoDateSchema = z
  .string()
  .regex(ISO_DATE_RE, 'Fecha inválida (usa YYYY-MM-DD)')
  .refine((value) => isValidISODate(value), 'La fecha no existe');

export const monthSchema = z
  .string()
  .regex(MONTH_KEY_RE, 'Mes inválido (usa YYYY-MM)')
  .refine((value) => isValidMonthKey(value), 'Mes inválido');

/** Montos positivos en centavos enteros. */
export const amountCentsSchema = z
  .number({ message: 'El monto es obligatorio' })
  .int('El monto debe estar en centavos enteros')
  .min(1, 'El monto debe ser mayor que cero')
  .max(MAX_AMOUNT_CENTS, 'El monto es demasiado alto');

export const bucketSchema = z.enum(['NEEDS', 'WANTS', 'SAVINGS']);
export const categoryTypeSchema = z.enum(['EXPENSE', 'INCOME']);
export const transactionTypeSchema = z.enum(['INCOME', 'EXPENSE']);
export const incomeTypeSchema = z.enum(['FIXED', 'VARIABLE']);
export const payFrequencySchema = z.enum(['MONTHLY', 'SEMIMONTHLY']);
export const ruleModeSchema = z.enum(['STRICT', 'ADJUSTED']);
export const goalStatusSchema = z.enum(['ACTIVE', 'COMPLETED', 'ARCHIVED']);

export const ruleSchema = z
  .object({
    needsBps: z.number().int().min(0).max(10_000),
    wantsBps: z.number().int().min(0).max(10_000),
    savingsBps: z.number().int().min(0).max(10_000),
  })
  .refine((rule) => isValidRule(rule), 'Los porcentajes deben sumar 100 %');

// ── Autenticación ─────────────────────────────────────────────────────
export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Escribe tu nombre').max(80, 'Nombre demasiado largo'),
  email: emailSchema,
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres')
    .max(128, 'La contraseña es demasiado larga'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Escribe tu contraseña').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Escribe tu contraseña actual').max(128),
  newPassword: z.string().min(8, 'La nueva contraseña debe tener al menos 8 caracteres').max(128),
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const twoFactorCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'El código debe tener 6 dígitos');
export type TwoFactorCodeInput = z.infer<typeof twoFactorCodeSchema>;

export const twoFactorVerifySchema = z.object({
  code: twoFactorCodeSchema,
});
export type TwoFactorVerifyInput = z.infer<typeof twoFactorVerifySchema>;

export const twoFactorRecoveryCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(8, 'Escribe tu código de recuperación')
    .max(32, 'Código de recuperación inválido'),
});
export type TwoFactorRecoveryCodeInput = z.infer<typeof twoFactorRecoveryCodeSchema>;

export const twoFactorEnableSchema = z.object({
  code: twoFactorCodeSchema,
});
export type TwoFactorEnableInput = z.infer<typeof twoFactorEnableSchema>;

export const twoFactorReauthSchema = z.object({
  currentPassword: z
    .string()
    .min(1, 'Escribe tu contraseña actual')
    .max(128, 'La contraseña es demasiado larga')
    .optional(),
});
export type TwoFactorReauthInput = z.infer<typeof twoFactorReauthSchema>;

// ── Perfil y onboarding ───────────────────────────────────────────────
export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Escribe tu nombre').max(80).optional(),
  monthlyNetIncomeCents: amountCentsSchema.optional(),
  incomeType: incomeTypeSchema.optional(),
  frequency: payFrequencySchema.optional(),
  firstPayDay: z.number().int().min(1).max(28).optional(),
  rule: ruleSchema.optional(),
  ruleMode: ruleModeSchema.optional(),
});
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

export const onboardingFixedExpenseSchema = z.object({
  name: z.string().trim().min(2, 'Nombre demasiado corto').max(60),
  amountCents: amountCentsSchema,
  categoryId: idSchema,
  dueDay: z.number().int().min(1).max(31),
});

export const onboardingGoalSchema = z.object({
  name: z.string().trim().min(2, 'Nombre demasiado corto').max(60),
  targetCents: amountCentsSchema,
  deadline: isoDateSchema.nullable().optional(),
  /** Ahorro previo que se registra como aporte inicial de la meta. */
  initialContributionCents: amountCentsSchema.optional(),
});

export const onboardingCompleteSchema = z
  .object({
    profile: z.object({
      name: z.string().trim().min(2).max(80).optional(),
      monthlyNetIncomeCents: amountCentsSchema,
      incomeType: incomeTypeSchema,
      frequency: payFrequencySchema,
      firstPayDay: z.number().int().min(1).max(28),
      rule: ruleSchema,
      ruleMode: ruleModeSchema,
    }),
    fixedExpenses: z.array(onboardingFixedExpenseSchema).max(20).default([]),
    /** Si ya tenía ahorro previo, es obligatorio crear la meta con su aporte inicial. */
    hasPriorSavings: z.boolean().default(false),
    goal: onboardingGoalSchema.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.hasPriorSavings) {
      if (!value.goal) {
        ctx.addIssue({
          code: 'custom',
          path: ['goal'],
          message: 'Si tienes ahorro previo, crea una meta para guardarlo',
        });
        return;
      }
      if (value.goal.initialContributionCents === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['goal', 'initialContributionCents'],
          message: 'Escribe el monto de tu ahorro previo',
        });
      } else if (value.goal.initialContributionCents > value.goal.targetCents) {
        ctx.addIssue({
          code: 'custom',
          path: ['goal', 'targetCents'],
          message: 'La meta debe ser al menos igual a tu ahorro previo',
        });
      }
    } else if (value.goal?.initialContributionCents !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['goal', 'initialContributionCents'],
        message: 'Solo registra un aporte inicial cuando tengas ahorro previo',
      });
    }
  });
export type OnboardingCompleteInput = z.infer<typeof onboardingCompleteSchema>;

// ── Categorías ────────────────────────────────────────────────────────
export const categoryCreateSchema = z
  .object({
    name: z.string().trim().min(2, 'Nombre demasiado corto').max(40, 'Nombre demasiado largo'),
    type: categoryTypeSchema,
    bucket: bucketSchema.nullable().optional(),
    icon: z.string().trim().min(1).max(40).default('circle'),
  })
  .superRefine((value, ctx) => {
    if (value.type === 'EXPENSE' && !value.bucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['bucket'],
        message: 'Elige el sobre al que pertenece la categoría',
      });
    }
    if (value.type === 'INCOME' && value.bucket) {
      ctx.addIssue({
        code: 'custom',
        path: ['bucket'],
        message: 'Las categorías de ingreso no pertenecen a un sobre',
      });
    }
  });
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;

export const categoryUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Nombre demasiado corto').max(40).optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  bucket: bucketSchema.optional(),
});
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>;

// ── Gastos fijos ──────────────────────────────────────────────────────
export const fixedExpenseCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nombre demasiado corto').max(60),
  amountCents: amountCentsSchema,
  categoryId: idSchema,
  dueDay: z.number().int().min(1, 'Día inválido').max(31, 'Día inválido'),
  active: z.boolean().default(true),
});
export type FixedExpenseCreateInput = z.infer<typeof fixedExpenseCreateSchema>;

export const fixedExpenseUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  amountCents: amountCentsSchema.optional(),
  categoryId: idSchema.optional(),
  dueDay: z.number().int().min(1).max(31).optional(),
  active: z.boolean().optional(),
});
export type FixedExpenseUpdateInput = z.infer<typeof fixedExpenseUpdateSchema>;

// ── Transacciones ─────────────────────────────────────────────────────
export const transactionCreateSchema = z.object({
  type: transactionTypeSchema,
  amountCents: amountCentsSchema,
  date: isoDateSchema,
  categoryId: idSchema,
  note: z.string().trim().max(200, 'La nota es demasiado larga').optional(),
  fixedExpenseId: idSchema.nullable().optional(),
});
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>;

export const transactionUpdateSchema = z.object({
  amountCents: amountCentsSchema.optional(),
  date: isoDateSchema.optional(),
  categoryId: idSchema.optional(),
  note: z.string().trim().max(200, 'La nota es demasiado larga').nullable().optional(),
});
export type TransactionUpdateInput = z.infer<typeof transactionUpdateSchema>;

export const transactionListQuerySchema = z.object({
  month: monthSchema.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  type: transactionTypeSchema.optional(),
  bucket: bucketSchema.optional(),
  categoryId: idSchema.optional(),
  q: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;

// ── Metas de ahorro ───────────────────────────────────────────────────
export const goalCreateSchema = z.object({
  name: z.string().trim().min(2, 'Nombre demasiado corto').max(60),
  targetCents: amountCentsSchema,
  deadline: isoDateSchema.nullable().optional(),
  icon: z.string().trim().min(1).max(40).default('piggy-bank'),
});
export type GoalCreateInput = z.infer<typeof goalCreateSchema>;

export const goalUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  targetCents: amountCentsSchema.optional(),
  deadline: isoDateSchema.nullable().optional(),
  icon: z.string().trim().min(1).max(40).optional(),
  status: goalStatusSchema.optional(),
});
export type GoalUpdateInput = z.infer<typeof goalUpdateSchema>;

export const contributionCreateSchema = z.object({
  amountCents: amountCentsSchema,
  date: isoDateSchema,
  note: z.string().trim().max(160, 'La nota es demasiado larga').optional(),
});
export type ContributionCreateInput = z.infer<typeof contributionCreateSchema>;

// ── Consultas ─────────────────────────────────────────────────────────
export const monthQuerySchema = z.object({
  month: monthSchema.optional(),
});

export const reportsQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).default(6),
  endMonth: monthSchema.optional(),
});
export type ReportsQuery = z.infer<typeof reportsQuerySchema>;
