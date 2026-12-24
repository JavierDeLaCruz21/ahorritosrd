import {
  BUCKETS,
  BUCKET_META,
  formatBpsPercent,
  formatDop,
  formatMonthLabel,
  type Bucket,
  type BudgetAlert,
  type GoalDTO,
} from '@ahorritosrd/shared';
import {
  ArrowDownLeft,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  Lightbulb,
  PiggyBank,
  Plus,
  ReceiptText,
  Target,
  TrendingUp,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ContributionSheet } from '../components/ContributionSheet';
import { FeedbackSurveyBanner } from '../components/FeedbackSurvey';
import { BucketsRing } from '../components/charts';
import { useQuickAdd } from '../components/AppLayout';
import {
  Button,
  Callout,
  EmptyState,
  ErrorState,
  ListSkeleton,
  ProgressBar,
  Skeleton,
  cn,
  type CalloutTone,
} from '../components/ui';
import { capitalize, currentMonthKey, greetingForNow, longDate, todayISO } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { useBudgetStatus, useInfiniteTransactions, useSession } from '../lib/queries';
import {
  BUCKET_CHIP,
  BUCKET_COLOR,
  BUCKET_ICON_BG,
  HEALTH_META,
  alertBoxClass,
  bucketColorForStatus,
  bucketStatusLabel,
} from '../lib/status';

const ALERT_TONE: Record<BudgetAlert['severity'], CalloutTone> = {
  info: 'info',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
};

export function DashboardPage() {
  const navigate = useNavigate();
  const session = useSession();
  const quickAdd = useQuickAdd();
  const month = currentMonthKey();
  const today = todayISO();

  const budgetQuery = useBudgetStatus(month);
  const recentQuery = useInfiniteTransactions({ month, limit: 6 });

  const [contributionGoal, setContributionGoal] = useState<GoalDTO | null>(null);

  const firstName = (session.data?.user.name ?? '').trim().split(/\s+/)[0] ?? '';
  const data = budgetQuery.data;
  const status = data?.status;

  const activeGoals = useMemo(
    () => (data?.goals ?? []).filter((goal) => goal.status === 'ACTIVE'),
    [data?.goals],
  );

  const pendingFixed = useMemo(
    () =>
      (data?.fixedExpenses ?? [])
        .filter((fixed) => fixed.active && !fixed.paidThisMonth)
        .sort((a, b) => a.dueDay - b.dueDay),
    [data?.fixedExpenses],
  );

  const recent = recentQuery.data?.pages[0]?.items ?? [];

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-muted">{longDate(today)}</p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">
            {greetingForNow()}
            {firstName ? `, ${firstName}` : ''}
          </h1>
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          <Button
            variant="secondary"
            icon={ArrowDownLeft}
            onClick={() => quickAdd.openCreate({ type: 'INCOME' })}
          >
            Registrar ingreso
          </Button>
          <Button icon={Plus} onClick={() => quickAdd.openCreate({ type: 'EXPENSE' })}>
            Registrar gasto
          </Button>
        </div>
      </header>

      {/* Acciones rápidas en móvil */}
      <div className="mb-4 grid grid-cols-3 gap-2 lg:hidden">
        <button
          type="button"
          onClick={() => quickAdd.openCreate({ type: 'EXPENSE' })}
          className="card-2 flex items-center justify-center gap-1.5 px-2 py-2.5 text-[13px] font-bold text-ink transition active:scale-[0.98]"
        >
          <Plus className="size-4 text-needs" aria-hidden="true" /> Gasto
        </button>
        <button
          type="button"
          onClick={() => quickAdd.openCreate({ type: 'INCOME' })}
          className="card-2 flex items-center justify-center gap-1.5 px-2 py-2.5 text-[13px] font-bold text-ink transition active:scale-[0.98]"
        >
          <ArrowDownLeft className="size-4 text-savings" aria-hidden="true" /> Ingreso
        </button>
        <button
          type="button"
          onClick={() =>
            activeGoals[0] ? setContributionGoal(activeGoals[0]) : navigate('/ahorro')
          }
          className="card-2 flex items-center justify-center gap-1.5 px-2 py-2.5 text-[13px] font-bold text-ink transition active:scale-[0.98]"
        >
          <PiggyBank className="size-4 text-wants" aria-hidden="true" /> Aportar
        </button>
      </div>

      <FeedbackSurveyBanner className="mb-4" />

      {budgetQuery.isLoading ? (
        <DashboardSkeleton />
      ) : budgetQuery.isError || !data || !status ? (
        <ErrorState
          message="No pudimos cargar tu resumen de este mes."
          onRetry={() => void budgetQuery.refetch()}
        />
      ) : (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            <div className="min-w-0 space-y-4">
              {/* ── Los tres sobres ── */}
              <section className="card p-5 sm:p-6" aria-label="Tus tres sobres">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-base font-extrabold text-ink">Tu mes en tres sobres</h2>
                    <p className="mt-0.5 text-xs text-muted">
                      {formatMonthLabel(status.month)} ·{' '}
                      {status.cycle.count > 1
                        ? `${status.cycle.index === 0 ? '1.ª' : '2.ª'} quincena, hasta el día ${Number(status.cycle.end.slice(8, 10))}`
                        : 'Mes completo'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/presupuesto')}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-needs-ink transition hover:bg-needs-soft"
                  >
                    Ver detalle <ArrowRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>

                <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center sm:gap-6">
                  <BucketsRing buckets={status.buckets} size={214} stroke={23}>
                    <span className="text-[10.5px] font-bold tracking-wide text-muted uppercase">
                      Disponible del mes
                    </span>
                    <span
                      className={cn(
                        'mt-0.5 text-[22px] leading-none font-extrabold tabular',
                        status.totals.availableCents < 0 ? 'text-danger-ink' : 'text-ink',
                      )}
                    >
                      {formatDop(status.totals.availableCents, { decimals: 'never' })}
                    </span>
                    <span className={cn('chip mt-2', HEALTH_META[status.health].chip)}>
                      {HEALTH_META[status.health].short}
                    </span>
                  </BucketsRing>

                  <div className="w-full min-w-0 flex-1 space-y-1">
                    {BUCKETS.map((bucket) => (
                      <BucketRow
                        key={bucket}
                        bucket={bucket}
                        status={status.buckets[bucket]}
                        onClick={() => navigate('/presupuesto')}
                      />
                    ))}
                  </div>
                </div>
              </section>

              {/* ── Avisos y sugerencias ── */}
              <AlertsCard
                alerts={status.alerts}
                suggestions={status.suggestions}
                health={status.health}
              />
            </div>

            <div className="min-w-0 space-y-4">
              {/* ── Puedes gastar hoy ── */}
              <section className="card overflow-hidden" aria-label="Cuánto puedes gastar hoy">
                <div className="bg-ink px-5 pt-5 pb-6 text-canvas sm:px-6">
                  <div className="flex items-center justify-between gap-2">
                    <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-canvas/65 uppercase">
                      <CalendarDays className="size-3.5" aria-hidden="true" />
                      Puedes gastar hoy
                    </p>
                    <span className="chip bg-canvas/10 text-canvas">
                      {status.cycle.count > 1
                        ? `${status.cycle.index === 0 ? '1.ª' : '2.ª'} quincena`
                        : 'Mes completo'}
                    </span>
                  </div>
                  <p className="mt-2 text-[34px] leading-none font-extrabold tracking-tight tabular sm:text-4xl">
                    {formatDop(
                      Math.max(
                        0,
                        (status.buckets.NEEDS.safeDailyCents ?? 0) +
                          (status.buckets.WANTS.safeDailyCents ?? 0),
                      ),
                      { decimals: 'never' },
                    )}
                  </p>
                  <p className="mt-2 text-[13px] leading-snug text-canvas/70">
                    Para lo que queda del mes:{' '}
                    {status.daysRemaining === 0
                      ? 'hoy es el último día'
                      : `${status.daysRemaining + 1} días contando hoy`}
                    . No incluye tus gastos fijos pendientes.
                  </p>
                </div>

                <div className="space-y-3 p-5 sm:p-6">
                  {(['NEEDS', 'WANTS'] as const).map((bucket) => {
                    const b = status.buckets[bucket];
                    const color = BUCKET_COLOR[bucket];
                    return (
                      <div key={bucket} className="flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2 text-sm font-semibold text-ink-soft">
                          <span
                            className="size-2.5 rounded-full"
                            style={{ backgroundColor: color }}
                            aria-hidden="true"
                          />
                          {BUCKET_META[bucket].shortLabel}
                        </span>
                        <span className="text-right">
                          <span className="block text-sm font-extrabold text-ink tabular">
                            {formatDop(b.safeDailyCents ?? 0, { decimals: 'never' })} / día
                          </span>
                          <span className="block text-[11px] text-muted">
                            {b.availableCents < 0
                              ? `Excedido por ${formatDop(-b.availableCents, { decimals: 'never' })}`
                              : `Quedan ${formatDop(b.availableCents, { decimals: 'never' })}`}
                          </span>
                        </span>
                      </div>
                    );
                  })}

                  <div className="grid grid-cols-3 gap-2 border-t border-line pt-4">
                    <MiniStat
                      label="Ingreso base"
                      value={formatDop(status.income.basisCents, { decimals: 'never' })}
                      icon={TrendingUp}
                    />
                    <MiniStat
                      label="Gastado"
                      value={formatDop(status.totals.spentCents, { decimals: 'never' })}
                      icon={ReceiptText}
                    />
                    <MiniStat
                      label="Ahorro"
                      value={`${status.totals.savingsRatePct} %`}
                      icon={PiggyBank}
                      accent={status.totals.savingsRatePct >= 20 ? 'var(--savings-ink)' : undefined}
                    />
                  </div>

                  {status.income.receivedCents === 0 && status.cycle.count > 1 ? (
                    <Callout tone="neutral" className="text-xs">
                      Aún no registras ingresos este mes. Tus sobres usan tu ingreso mensual
                      esperado; cuando recibas tu quincena, regístrala.
                    </Callout>
                  ) : null}
                </div>
              </section>

              {/* ── Metas ── */}
              <section className="card p-5 sm:p-6" aria-label="Tus metas de ahorro">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-ink">Tus metas</h2>
                  <button
                    type="button"
                    onClick={() => navigate('/ahorro')}
                    className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-savings-ink transition hover:bg-savings-soft"
                  >
                    Ver todas <ArrowRight className="size-3.5" aria-hidden="true" />
                  </button>
                </div>
                {activeGoals.length === 0 ? (
                  <div className="flex flex-col items-start gap-3 rounded-2xl bg-surface-2 p-4">
                    <p className="flex items-start gap-2 text-sm text-ink-soft">
                      <Target className="mt-0.5 size-4 shrink-0 text-savings" aria-hidden="true" />
                      Dale un destino a tu 20 %: un fondo de emergencia, un viaje o saldar una
                      deuda.
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={Plus}
                      onClick={() => navigate('/ahorro')}
                    >
                      Crear una meta
                    </Button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeGoals.slice(0, 2).map((goal) => (
                      <div key={goal.id} className="rounded-2xl bg-surface-2 p-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-savings-soft text-savings-ink">
                            <CategoryIcon name={goal.icon} className="size-[18px]" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <p className="truncate text-sm font-bold text-ink">{goal.name}</p>
                              <span className="shrink-0 text-xs font-extrabold text-savings-ink tabular">
                                {goal.pct} %
                              </span>
                            </div>
                            <ProgressBar
                              value={goal.pct / 100}
                              color="var(--savings)"
                              className="mt-1.5 h-1.5"
                              label={`Progreso de ${goal.name}`}
                            />
                            <p className="mt-1.5 text-xs text-muted tabular">
                              {formatDop(goal.savedCents, { decimals: 'never' })} de{' '}
                              {formatDop(goal.targetCents, { decimals: 'never' })}
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 flex items-center justify-between gap-2">
                          <span className="text-[11px] text-muted">
                            {goal.contributedThisMonthCents > 0
                              ? `Aportaste ${formatDop(goal.contributedThisMonthCents, { decimals: 'never' })} este mes`
                              : 'Sin aportes este mes'}
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={Plus}
                            onClick={() => setContributionGoal(goal)}
                          >
                            Aportar
                          </Button>
                        </div>
                      </div>
                    ))}
                    {activeGoals.length > 2 ? (
                      <p className="text-xs text-muted">
                        Y {activeGoals.length - 2}{' '}
                        {activeGoals.length - 2 === 1 ? 'meta más' : 'metas más'} en Ahorro.
                      </p>
                    ) : null}
                  </div>
                )}
              </section>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
            {/* ── Últimos movimientos ── */}
            <section className="card min-w-0 p-5 sm:p-6" aria-label="Últimos movimientos">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-ink">Últimos movimientos</h2>
                <button
                  type="button"
                  onClick={() => navigate('/movimientos')}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-needs-ink transition hover:bg-needs-soft"
                >
                  Ver todos <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              {recentQuery.isLoading ? (
                <ListSkeleton rows={3} />
              ) : recentQuery.isError ? (
                <Callout tone="danger">No pudimos cargar tus movimientos recientes.</Callout>
              ) : recent.length === 0 ? (
                <EmptyState
                  icon={ReceiptText}
                  title="Aún no hay movimientos este mes"
                  description="Registra tu primer gasto o ingreso y mira cómo se mueven tus sobres."
                  action={
                    <Button icon={Plus} size="sm" onClick={() => quickAdd.openCreate()}>
                      Nuevo movimiento
                    </Button>
                  }
                />
              ) : (
                <ul className="-mx-2 divide-y divide-line/70">
                  {recent.map((tx) => (
                    <li key={tx.id} className="flex items-center gap-3 px-2 py-2.5">
                      <span
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-full',
                          tx.type === 'INCOME' || !tx.bucket
                            ? 'bg-savings-soft text-savings'
                            : BUCKET_ICON_BG[tx.bucket],
                        )}
                      >
                        <CategoryIcon name={tx.category.icon} className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-ink">
                          {tx.type === 'INCOME' ? tx.note || tx.category.name : tx.category.name}
                        </p>
                        <p className="truncate text-xs text-muted">
                          {tx.type === 'EXPENSE' && tx.note ? `${tx.note} · ` : ''}
                          {shortDay(tx.date)}
                          {tx.type === 'INCOME' ? ` · ${tx.category.name}` : ''}
                        </p>
                      </div>
                      <span
                        className={cn(
                          'shrink-0 text-sm font-extrabold tabular',
                          tx.type === 'INCOME' ? 'text-savings-ink' : 'text-ink',
                        )}
                      >
                        {tx.type === 'INCOME' ? '+' : '−'}
                        {formatDop(tx.amountCents)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* ── Próximos pagos fijos ── */}
            <section className="card min-w-0 p-5 sm:p-6" aria-label="Gastos fijos pendientes">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-extrabold text-ink">Fijos por pagar</h2>
                  <p className="text-xs text-muted">Ya están reservados en tus sobres.</p>
                </div>
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-needs-ink transition hover:bg-needs-soft"
                  onClick={() => navigate('/presupuesto')}
                >
                  Gestionar <ArrowRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              {pendingFixed.length === 0 ? (
                <div className="flex items-center gap-3 rounded-2xl bg-savings-soft/60 p-3.5 text-sm font-semibold text-savings-ink">
                  <CalendarClock className="size-[18px] shrink-0" aria-hidden="true" />
                  {data.fixedExpenses.length === 0
                    ? 'No tienes gastos fijos registrados.'
                    : '¡Todos tus gastos fijos de este mes están pagados!'}
                </div>
              ) : (
                <ul className="space-y-1">
                  {pendingFixed.slice(0, 4).map((fixed) => {
                    const overdue = fixed.dueDay < Number(today.slice(8, 10));
                    return (
                      <li key={fixed.id} className="flex items-center gap-3 rounded-2xl px-1 py-2">
                        <span
                          className={cn(
                            'flex size-9 shrink-0 items-center justify-center rounded-full',
                            fixed.category.bucket
                              ? BUCKET_ICON_BG[fixed.category.bucket]
                              : 'bg-surface-2 text-muted',
                          )}
                        >
                          <CategoryIcon name={fixed.category.icon} className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-bold text-ink">{fixed.name}</p>
                          <p
                            className={cn(
                              'text-xs',
                              overdue ? 'font-semibold text-danger-ink' : 'text-muted',
                            )}
                          >
                            {overdue ? 'Venció' : 'Vence'} el día {fixed.dueDay}
                            {fixed.category.bucket ? (
                              <span
                                className={cn(
                                  'ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                                  BUCKET_CHIP[fixed.category.bucket],
                                )}
                              >
                                {BUCKET_META[fixed.category.bucket].shortLabel}
                              </span>
                            ) : null}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="text-sm font-extrabold text-ink tabular">
                            {formatDop(fixed.amountCents, { decimals: 'never' })}
                          </span>
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              quickAdd.openCreate({
                                type: 'EXPENSE',
                                amountCents: fixed.amountCents,
                                categoryId: fixed.categoryId,
                                fixedExpenseId: fixed.id,
                                fixedName: fixed.name,
                                date: today,
                              })
                            }
                          >
                            Pagar
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                  {pendingFixed.length > 4 ? (
                    <li className="px-1 pt-1 text-xs text-muted">
                      Y {pendingFixed.length - 4} fijos más este mes.
                    </li>
                  ) : null}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}

      <ContributionSheet
        open={Boolean(contributionGoal)}
        onClose={() => setContributionGoal(null)}
        goal={contributionGoal}
      />
    </div>
  );
}

function BucketRow({
  bucket,
  status,
  onClick,
}: {
  bucket: Bucket;
  status: {
    allocatedCents: number;
    spentCents: number;
    committedCents: number;
    pctUsed: number;
    shareBps: number;
    status: 'ON_TRACK' | 'WATCH' | 'OVER';
  };
  onClick: () => void;
}) {
  const meta = BUCKET_META[bucket];
  const usedCents =
    bucket === 'SAVINGS' ? status.spentCents : status.spentCents + status.committedCents;
  const ratio = status.allocatedCents > 0 ? usedCents / status.allocatedCents : 0;
  return (
    <button
      type="button"
      onClick={onClick}
      className="group w-full rounded-2xl p-2.5 text-left transition hover:bg-surface-2 sm:p-3"
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-full',
            BUCKET_ICON_BG[bucket],
          )}
        >
          <CategoryIcon name={meta.icon} className="size-[17px]" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-[13px] font-bold text-ink">
              {meta.label}{' '}
              <span className="font-semibold text-muted">
                · {formatBpsPercent(status.shareBps)}
              </span>
            </p>
            <span
              className={cn(
                'chip shrink-0 px-2 py-0.5 text-[10.5px]',
                status.status === 'ON_TRACK'
                  ? 'bg-savings-soft text-savings-ink'
                  : status.status === 'WATCH'
                    ? 'bg-warning-soft text-warning-ink'
                    : 'bg-danger-soft text-danger-ink',
              )}
            >
              {bucketStatusLabel(bucket, status.status)}
            </span>
          </div>
          <ProgressBar
            value={ratio}
            color={bucketColorForStatus(bucket, status.status)}
            className="mt-1.5 h-1.5"
            label={`Uso de ${meta.label}`}
          />
          <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
            <span className="truncate tabular">
              {formatDop(usedCents, { decimals: 'never' })} de{' '}
              {formatDop(status.allocatedCents, { decimals: 'never' })}
            </span>
            <span className="shrink-0 font-bold tabular">{status.pctUsed} %</span>
          </div>
        </div>
      </div>
      {status.committedCents > 0 && bucket !== 'SAVINGS' ? (
        <p className="mt-1 pl-12 text-[11px] text-muted">
          Incluye {formatDop(status.committedCents, { decimals: 'never' })} reservado para fijos
        </p>
      ) : null}
    </button>
  );
}

function AlertsCard({
  alerts,
  suggestions,
  health,
}: {
  alerts: BudgetAlert[];
  suggestions: { code: string; message: string }[];
  health: 'GOOD' | 'AT_RISK' | 'CRITICAL';
}) {
  if (alerts.length === 0 && suggestions.length === 0) {
    return (
      <section className="card p-5 sm:p-6" aria-label="Avisos">
        <Callout tone="success">
          <p className="font-bold">¡Vas bien! Tus tres sobres están en orden.</p>
          <p className="mt-0.5 text-[13px] opacity-90">
            Sigue registrando tus gastos para mantener el rumbo hasta el cierre del mes.
          </p>
        </Callout>
      </section>
    );
  }
  return (
    <section className="card p-5 sm:p-6" aria-label="Avisos y sugerencias">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-base font-extrabold text-ink">Avisos y sugerencias</h2>
        {health !== 'GOOD' ? (
          <span className={cn('chip', HEALTH_META[health].chip)}>{HEALTH_META[health].short}</span>
        ) : null}
      </div>
      <div className="space-y-2.5">
        {alerts.map((alert) => (
          <div
            key={alert.code}
            className={cn(
              'flex items-start gap-2.5 rounded-2xl p-3.5 text-[13px] leading-relaxed',
              alertBoxClass(alert.severity),
            )}
          >
            <AlertDot severity={alert.severity} />
            <p>{alert.message}</p>
          </div>
        ))}
        {suggestions.map((suggestion) => (
          <div
            key={suggestion.code}
            className="flex items-start gap-2.5 rounded-2xl bg-surface-2 p-3.5 text-[13px] leading-relaxed text-ink-soft"
          >
            <Lightbulb className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <p>{suggestion.message}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function AlertDot({ severity }: { severity: BudgetAlert['severity'] }) {
  const tone = ALERT_TONE[severity];
  const color =
    tone === 'danger'
      ? 'bg-danger'
      : tone === 'warning'
        ? 'bg-warning'
        : tone === 'success'
          ? 'bg-savings'
          : 'bg-info';
  return <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', color)} aria-hidden="true" />;
}

function MiniStat({
  label,
  value,
  icon: Icon,
  accent,
}: {
  label: string;
  value: string;
  icon: typeof TrendingUp;
  accent?: string;
}) {
  return (
    <div className="min-w-0 rounded-2xl bg-surface-2 px-2.5 py-2.5">
      <p className="flex items-center gap-1 text-[10.5px] font-bold tracking-wide text-muted uppercase">
        <Icon className="size-3" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </p>
      <p
        className="mt-1 truncate text-[13px] font-extrabold tabular sm:text-sm"
        style={{ color: accent ?? 'var(--ink)' }}
      >
        {value}
      </p>
    </div>
  );
}

function shortDay(date: string): string {
  return capitalize(
    new Intl.DateTimeFormat('es-DO', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${date}T12:00:00Z`),
    ),
  ).replace('.', '');
}

function DashboardSkeleton() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="space-y-4">
        <div className="card p-6">
          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <Skeleton className="size-[214px] shrink-0 rounded-full" />
            <div className="w-full flex-1 space-y-4">
              {[0, 1, 2].map((index) => (
                <div key={index} className="space-y-2">
                  <Skeleton className="h-4 w-1/2 rounded-full" />
                  <Skeleton className="h-2 w-full rounded-full" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <Skeleton className="h-36 rounded-3xl" />
      </div>
      <div className="space-y-4">
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-52 rounded-3xl" />
      </div>
    </div>
  );
}
