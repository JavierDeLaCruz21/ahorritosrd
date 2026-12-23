import type { Bucket, CategoryType } from './defaults';
import type { ISODate } from './dates';
import type { BucketStatusLevel, BudgetStatusResult, HealthLevel, IncomeType } from './engine';
import type { PayFrequency } from './schedule';

export type RuleMode = 'STRICT' | 'ADJUSTED';
export type GoalStatus = 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  /** Si la cuenta tiene contraseña local (las cuentas solo-Google no). */
  hasPassword: boolean;
  /** Si la cuenta está vinculada a Google. */
  googleLinked: boolean;
}

export interface AuthProvidersResponse {
  /** Si el servidor tiene configurado Google OAuth. */
  google: boolean;
}

export interface ProfileDTO {
  monthlyNetIncomeCents: number;
  incomeType: IncomeType;
  frequency: PayFrequency;
  firstPayDay: number;
  rule: { needsBps: number; wantsBps: number; savingsBps: number };
  ruleMode: RuleMode;
  onboardingCompleted: boolean;
}

export interface SessionResponse {
  user: UserDTO;
  profile: ProfileDTO;
}

export interface CategoryRef {
  id: string;
  name: string;
  icon: string;
  type: CategoryType;
  bucket: Bucket | null;
}

export interface CategoryDTO extends CategoryRef {
  isSystem: boolean;
  sortOrder: number;
  /** Solo en categorías de gasto: monto gastado en el mes consultado (si se pidió). */
  spentThisMonthCents?: number;
}

export interface FixedExpenseDTO {
  id: string;
  name: string;
  amountCents: number;
  dueDay: number;
  active: boolean;
  categoryId: string;
  category: CategoryRef;
  /** Solo cuando la consulta incluye un mes: si ya se registró el pago de ese mes. */
  paidThisMonth?: boolean;
  /** Transacción que pagó el gasto fijo en el mes consultado (para deshacer el pago). */
  paidTransactionId?: string | null;
  paidDate?: ISODate | null;
}

export interface TransactionDTO {
  id: string;
  type: 'INCOME' | 'EXPENSE';
  amountCents: number;
  date: ISODate;
  note: string | null;
  fixedExpenseId: string | null;
  categoryId: string;
  category: CategoryRef;
  /** Bolsillo instantáneo del gasto (null en ingresos). */
  bucket: Bucket | null;
  createdAt: string;
}

export interface TransactionListResponse {
  items: TransactionDTO[];
  total: number;
  page: number;
  limit: number;
}

export interface GoalContributionDTO {
  id: string;
  goalId: string;
  amountCents: number;
  date: ISODate;
  note: string | null;
  createdAt: string;
}

export interface GoalDTO {
  id: string;
  name: string;
  icon: string;
  targetCents: number;
  deadline: ISODate | null;
  status: GoalStatus;
  savedCents: number;
  remainingCents: number;
  pct: number;
  suggestedMonthlyCents: number | null;
  contributedThisMonthCents: number;
  contributions: GoalContributionDTO[];
  createdAt: string;
}

export interface CategorySpendingDTO {
  categoryId: string;
  name: string;
  icon: string;
  bucket: Bucket;
  spentCents: number;
  count: number;
}

export interface BudgetStatusResponse {
  status: BudgetStatusResult;
  goals: GoalDTO[];
  byCategory: CategorySpendingDTO[];
  fixedExpenses: FixedExpenseDTO[];
}

export interface ReportBucketSummary {
  allocatedCents: number;
  spentCents: number;
  committedCents: number;
  pctUsed: number;
  status: BucketStatusLevel;
}

export interface ReportMonthDTO {
  month: string;
  incomeReceivedCents: number;
  basisCents: number;
  buckets: Record<Bucket, ReportBucketSummary>;
  savedCents: number;
  savingsRatePct: number;
  health: HealthLevel;
}

export interface ReportResponse {
  months: ReportMonthDTO[];
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}
