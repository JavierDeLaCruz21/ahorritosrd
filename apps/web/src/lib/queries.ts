import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  isTwoFactorRequired,
  type AuthProvidersResponse,
  type Bucket,
  type BudgetStatusResponse,
  type CategoryCreateInput,
  type CategoryDTO,
  type CategoryUpdateInput,
  type ContributionCreateInput,
  type FixedExpenseCreateInput,
  type FixedExpenseDTO,
  type FixedExpenseUpdateInput,
  type GoalCreateInput,
  type GoalDTO,
  type GoalStatus,
  type GoalUpdateInput,
  type LoginResponse,
  type OnboardingCompleteInput,
  type ProfileUpdateInput,
  type ReportResponse,
  type SessionResponse,
  type TransactionCreateInput,
  type TransactionDTO,
  type TransactionListResponse,
  type TransactionUpdateInput,
  type TwoFactorRecoveryCodesResponse,
  type TwoFactorSetupResponse,
  type TwoFactorStatusResponse,
  type TwoFactorVerifyResponse,
} from '@ahorritosrd/shared';
import { ApiError, apiFetch } from './api';

// ── Claves de caché ─────────────────────────────────────────────────────
export interface TransactionFilters {
  month?: string;
  type?: 'INCOME' | 'EXPENSE';
  bucket?: Bucket;
  q?: string;
  limit?: number;
}

export const qk = {
  me: ['me'] as const,
  authProviders: ['auth-providers'] as const,
  twoFactorStatus: ['two-factor-status'] as const,
  budget: (month?: string) => ['budget', month ?? 'current'] as const,
  categories: (month?: string) => ['categories', month ?? 'all'] as const,
  transactions: (filters: TransactionFilters) => ['transactions', filters] as const,
  goals: (status?: GoalStatus) => ['goals', status ?? 'ALL'] as const,
  reports: (months: number, endMonth?: string) =>
    ['reports', months, endMonth ?? 'current'] as const,
};

/** Todo lo que depende de movimientos, fijos, metas o perfil. */
const FINANCE_KEYS = [
  'budget',
  'categories',
  'fixed-expenses',
  'transactions',
  'goals',
  'reports',
  'feedback-survey-activity',
] as const;

function invalidateFinance(qc: QueryClient): Promise<void> {
  return Promise.all(FINANCE_KEYS.map((key) => qc.invalidateQueries({ queryKey: [key] }))).then(
    () => undefined,
  );
}

function removeFinance(qc: QueryClient): void {
  for (const key of FINANCE_KEYS) qc.removeQueries({ queryKey: [key] });
}

function invalidateBudgets(qc: QueryClient): Promise<void> {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ['budget'] }),
    qc.invalidateQueries({ queryKey: ['reports'] }),
  ]).then(() => undefined);
}

// ── Consultas ───────────────────────────────────────────────────────────
export function useSession() {
  return useQuery({
    queryKey: qk.me,
    queryFn: async (): Promise<SessionResponse | null> => {
      try {
        return await apiFetch<SessionResponse>('/auth/me');
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    retry: false,
    staleTime: 60_000,
  });
}

export function useBudgetStatus(month?: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.budget(month),
    queryFn: () =>
      apiFetch<BudgetStatusResponse>(`/budget/status${month ? `?month=${month}` : ''}`),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

export function useCategories(month?: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.categories(month),
    queryFn: () => apiFetch<CategoryDTO[]>(`/categories${month ? `?month=${month}` : ''}`),
    enabled: options.enabled ?? true,
    staleTime: 60_000,
  });
}

export function useGoals(status?: GoalStatus, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.goals(status),
    queryFn: () => apiFetch<GoalDTO[]>(`/goals${status ? `?status=${status}` : ''}`),
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

export function useReports(months: number, endMonth?: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.reports(months, endMonth),
    queryFn: () => {
      const params = new URLSearchParams({ months: String(months) });
      if (endMonth) params.set('endMonth', endMonth);
      return apiFetch<ReportResponse>(`/reports/monthly?${params.toString()}`);
    },
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

export function useInfiniteTransactions(
  filters: TransactionFilters,
  options: { enabled?: boolean } = {},
) {
  return useInfiniteQuery({
    queryKey: qk.transactions(filters),
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams();
      if (filters.month) params.set('month', filters.month);
      if (filters.type) params.set('type', filters.type);
      if (filters.bucket) params.set('bucket', filters.bucket);
      if (filters.q) params.set('q', filters.q);
      params.set('limit', String(filters.limit ?? 30));
      params.set('page', String(pageParam));
      return apiFetch<TransactionListResponse>(`/transactions?${params.toString()}`);
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page * lastPage.limit < lastPage.total ? lastPage.page + 1 : undefined,
    placeholderData: keepPreviousData,
    enabled: options.enabled ?? true,
  });
}

// ── Autenticación y perfil ──────────────────────────────────────────────
export function useAuthProviders() {
  return useQuery({
    queryKey: qk.authProviders,
    queryFn: () => apiFetch<AuthProvidersResponse>('/auth/providers'),
    staleTime: 60_000,
    retry: false,
  });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      apiFetch<LoginResponse>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (result) => {
      if (isTwoFactorRequired(result)) return;
      removeFinance(qc);
      qc.setQueryData(qk.me, result);
    },
  });
}

export function useTwoFactorVerify() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, method = 'totp' }: { code: string; method?: 'totp' | 'recovery' }) =>
      apiFetch<TwoFactorVerifyResponse>(
        method === 'recovery' ? '/auth/2fa/verify-recovery' : '/auth/2fa/verify',
        { method: 'POST', body: { code } },
      ),
    onSuccess: () => {
      removeFinance(qc);
    },
  });
}

export function useCancelTwoFactorChallenge() {
  return useMutation({
    mutationFn: () => apiFetch<void>('/auth/2fa/cancel', { method: 'POST' }),
  });
}

export function useTwoFactorStatus(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: qk.twoFactorStatus,
    queryFn: () => apiFetch<TwoFactorStatusResponse>('/auth/2fa/status'),
    enabled: options.enabled ?? true,
    staleTime: 30_000,
  });
}

export function useTwoFactorSetup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { currentPassword?: string }) =>
      apiFetch<TwoFactorSetupResponse>('/auth/2fa/setup', { method: 'POST', body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.twoFactorStatus }),
  });
}

export function useTwoFactorEnable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { code: string }) =>
      apiFetch<TwoFactorRecoveryCodesResponse>('/auth/2fa/enable', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.twoFactorStatus }),
  });
}

export function useTwoFactorDisable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { currentPassword?: string }) =>
      apiFetch<{ enabled: false }>('/auth/2fa/disable', { method: 'POST', body: input }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.twoFactorStatus }),
  });
}

export function useRegenerateRecoveryCodes() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { currentPassword?: string }) =>
      apiFetch<TwoFactorRecoveryCodesResponse>('/auth/2fa/recovery-codes/regenerate', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.twoFactorStatus }),
  });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; email: string; password: string }) =>
      apiFetch<SessionResponse>('/auth/register', { method: 'POST', body: input }),
    onSuccess: (session) => {
      removeFinance(qc);
      qc.setQueryData(qk.me, session);
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch<void>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      removeFinance(qc);
      qc.setQueryData(qk.me, null);
    },
  });
}

export function useCompleteOnboarding() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: OnboardingCompleteInput) =>
      apiFetch<SessionResponse>('/onboarding/complete', { method: 'POST', body: input }),
    onSuccess: (session) => {
      qc.setQueryData(qk.me, session);
      return invalidateFinance(qc);
    },
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ProfileUpdateInput) =>
      apiFetch<SessionResponse>('/profile', { method: 'PATCH', body: input }),
    onSuccess: (session) => {
      qc.setQueryData(qk.me, session);
      return invalidateBudgets(qc);
    },
  });
}

export function useChangePassword() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      apiFetch<SessionResponse>('/auth/change-password', { method: 'POST', body: input }),
    onSuccess: (session) => {
      qc.setQueryData(qk.me, session);
    },
  });
}

// ── Movimientos ─────────────────────────────────────────────────────────
export function useCreateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: TransactionCreateInput) =>
      apiFetch<TransactionDTO>('/transactions', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useUpdateTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: TransactionUpdateInput }) =>
      apiFetch<TransactionDTO>(`/transactions/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/transactions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(qc),
  });
}

// ── Gastos fijos ────────────────────────────────────────────────────────
export function useCreateFixedExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FixedExpenseCreateInput) =>
      apiFetch<FixedExpenseDTO>('/fixed-expenses', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useUpdateFixedExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: FixedExpenseUpdateInput }) =>
      apiFetch<FixedExpenseDTO>(`/fixed-expenses/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteFixedExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/fixed-expenses/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export interface PayFixedInput {
  fixed: Pick<FixedExpenseDTO, 'id' | 'categoryId' | 'amountCents'>;
  amountCents: number;
  date: string;
  note?: string;
}

export function usePayFixedExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ fixed, amountCents, date, note }: PayFixedInput) =>
      apiFetch<TransactionDTO>('/transactions', {
        method: 'POST',
        body: {
          type: 'EXPENSE',
          amountCents,
          date,
          categoryId: fixed.categoryId,
          fixedExpenseId: fixed.id,
          ...(note ? { note } : {}),
        } satisfies TransactionCreateInput,
      }),
    onSuccess: () => invalidateFinance(qc),
  });
}

// ── Categorías ──────────────────────────────────────────────────────────
export function useCreateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CategoryCreateInput) =>
      apiFetch<CategoryDTO>('/categories', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useUpdateCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: CategoryUpdateInput }) =>
      apiFetch<CategoryDTO>(`/categories/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: input,
      }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/categories/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(qc),
  });
}

// ── Metas de ahorro ─────────────────────────────────────────────────────
export function useCreateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalCreateInput) =>
      apiFetch<GoalDTO>('/goals', { method: 'POST', body: input }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useUpdateGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: GoalUpdateInput }) =>
      apiFetch<GoalDTO>(`/goals/${encodeURIComponent(id)}`, { method: 'PATCH', body: input }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch<void>(`/goals/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useContribute() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ goalId, input }: { goalId: string; input: ContributionCreateInput }) =>
      apiFetch<GoalDTO>(`/goals/${encodeURIComponent(goalId)}/contributions`, {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteContribution() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ goalId, contributionId }: { goalId: string; contributionId: string }) =>
      apiFetch<void>(
        `/goals/${encodeURIComponent(goalId)}/contributions/${encodeURIComponent(contributionId)}`,
        { method: 'DELETE' },
      ),
    onSuccess: () => invalidateFinance(qc),
  });
}
