import {
  EMERGENCY_FUND_MONTHS,
  SUGGESTED_EMERGENCY_GOAL_NAME,
  formatBpsPercent,
  formatDop,
  type GoalContributionDTO,
  type GoalDTO,
} from '@ahorritosrd/shared';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  Pencil,
  PiggyBank,
  Plus,
  Target,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { ContributionSheet } from '../components/ContributionSheet';
import { GoalSheet } from '../components/GoalSheet';
import { ProgressRing } from '../components/charts';
import { useToast } from '../components/Toast';
import {
  Button,
  Callout,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Skeleton,
  cn,
} from '../components/ui';
import { longDateWithYear, monthTitle, shortDate } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { useBudgetStatus, useDeleteContribution, useGoals } from '../lib/queries';
import { bucketStatusLabel } from '../lib/status';

interface GoalSheetState {
  open: boolean;
  goal: GoalDTO | null;
  initial?: { name?: string; targetCents?: number };
}

interface ContributionToDelete {
  goalId: string;
  goalName: string;
  contribution: GoalContributionDTO;
}

export function SavingsPage() {
  const toast = useToast();
  const budgetQuery = useBudgetStatus();
  const goalsQuery = useGoals();
  const archivedQuery = useGoals('ARCHIVED');
  const deleteContribution = useDeleteContribution();

  const [goalSheet, setGoalSheet] = useState<GoalSheetState>({ open: false, goal: null });
  const [contributionGoalId, setContributionGoalId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState(false);
  const [toDelete, setToDelete] = useState<ContributionToDelete | null>(null);

  const status = budgetQuery.data?.status;
  const savings = status?.buckets.SAVINGS;
  const goals = useMemo(() => goalsQuery.data ?? [], [goalsQuery.data]);
  const archivedGoals = archivedQuery.data ?? [];

  const contributionGoal = useMemo(
    () => goals.find((goal) => goal.id === contributionGoalId) ?? null,
    [goals, contributionGoalId],
  );

  const totalSaved = useMemo(
    () =>
      goals
        .filter((goal) => goal.status !== 'ARCHIVED')
        .reduce((sum, goal) => sum + goal.savedCents, 0),
    [goals],
  );

  const suggestedEmergencyCents = useMemo(() => {
    const fixedNeeds = (budgetQuery.data?.fixedExpenses ?? [])
      .filter((fixed) => fixed.active && fixed.category.bucket === 'NEEDS')
      .reduce((sum, fixed) => sum + fixed.amountCents, 0);
    if (fixedNeeds > 0) return fixedNeeds * EMERGENCY_FUND_MONTHS;
    if (status) return status.buckets.NEEDS.allocatedCents * EMERGENCY_FUND_MONTHS;
    return 0;
  }, [budgetQuery.data?.fixedExpenses, status]);

  const savingsAlert = useMemo(() => {
    if (!status || !savings) return null;
    if (savings.status === 'ON_TRACK') return null;
    const alert = status.alerts.find((item) => item.code === 'SAVINGS_BEHIND');
    if (alert) return alert.message;
    if (!status.isCurrentMonth) {
      return `En ${monthTitle(status.month).toLowerCase()} no completaste tu meta de ahorro de ${formatDop(savings.allocatedCents)}.`;
    }
    return `Vas por detrás de tu meta de ahorro de este mes (${formatDop(savings.spentCents)} de ${formatDop(savings.allocatedCents)}).`;
  }, [status, savings]);

  const hasAnyGoals = goals.length > 0 || archivedGoals.length > 0;

  function openNewGoal(withEmergencySuggestion: boolean) {
    setGoalSheet({
      open: true,
      goal: null,
      ...(withEmergencySuggestion
        ? {
            initial: {
              name: SUGGESTED_EMERGENCY_GOAL_NAME,
              ...(suggestedEmergencyCents > 0 ? { targetCents: suggestedEmergencyCents } : {}),
            },
          }
        : {}),
    });
  }

  async function handleDeleteContribution() {
    if (!toDelete) return;
    try {
      await deleteContribution.mutateAsync({
        goalId: toDelete.goalId,
        contributionId: toDelete.contribution.id,
      });
      toast('Aporte eliminado.', { tone: 'success' });
      setToDelete(null);
    } catch {
      setToDelete(null);
      toast('No pudimos eliminar el aporte. Intenta de nuevo.', { tone: 'error' });
    }
  }

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">Ahorro</h1>
          <p className="mt-1 text-sm text-muted">
            Tu yo del futuro: metas claras y aportes que cuentan en tu 20 %.
          </p>
        </div>
        <Button icon={Plus} onClick={() => openNewGoal(false)}>
          Nueva meta
        </Button>
      </header>

      {/* ── Sobre de ahorro del mes ── */}
      {budgetQuery.isLoading ? (
        <Skeleton className="mb-6 h-48 rounded-3xl" />
      ) : budgetQuery.isError || !status || !savings ? (
        <ErrorState
          message="No pudimos cargar tu sobre de ahorro."
          onRetry={() => void budgetQuery.refetch()}
        />
      ) : (
        <section className="card mb-6 p-5 sm:p-6" aria-label="Tu sobre de ahorro este mes">
          <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr] lg:items-center lg:gap-8">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-ink">
                  Tu sobre de Ahorro en {monthTitle(status.month).toLowerCase()}
                </h2>
                <span
                  className={cn(
                    'chip',
                    savings.status === 'ON_TRACK'
                      ? 'bg-savings-soft text-savings-ink'
                      : 'bg-warning-soft text-warning-ink',
                  )}
                >
                  {bucketStatusLabel('SAVINGS', savings.status)}
                </span>
              </div>

              <div className="mt-4 flex items-center gap-4">
                <ProgressRing
                  pct={savings.allocatedCents > 0 ? savings.spentCents / savings.allocatedCents : 0}
                  size={92}
                  stroke={9}
                  color={savings.status === 'ON_TRACK' ? 'var(--savings)' : 'var(--warning)'}
                >
                  <span className="text-base font-extrabold text-ink tabular">
                    {savings.pctUsed} %
                  </span>
                </ProgressRing>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-bold tracking-wide text-muted uppercase">
                    Ahorrado este mes
                  </p>
                  <p className="text-[26px] leading-tight font-extrabold text-ink tabular">
                    {formatDop(savings.spentCents)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted tabular">
                    Meta del mes: {formatDop(savings.allocatedCents)} (
                    {formatBpsPercent(savings.shareBps)} de tu ingreso base)
                  </p>
                </div>
              </div>

              {savings.availableCents > 0 ? (
                <p className="mt-3 text-[13px] text-muted">
                  Te faltan{' '}
                  <span className="font-bold text-ink-soft">
                    {formatDop(savings.availableCents)}
                  </span>{' '}
                  para completar tu {formatBpsPercent(savings.shareBps)} de este mes.
                </p>
              ) : savings.availableCents < 0 ? (
                <p className="mt-3 text-[13px] font-semibold text-savings-ink">
                  ¡Superaste tu meta del mes por {formatDop(-savings.availableCents)}! Ese extra
                  también cuenta.
                </p>
              ) : (
                <p className="mt-3 text-[13px] font-semibold text-savings-ink">
                  ¡Completaste tu meta de ahorro de este mes!
                </p>
              )}

              {status.cycle.count > 1 && status.isCurrentMonth ? (
                <p className="mt-1 text-xs text-muted">
                  Referencia por quincena: ≈{' '}
                  <span className="font-semibold text-ink-soft">
                    {formatDop(Math.floor(savings.allocatedCents / 2), { decimals: 'never' })}
                  </span>{' '}
                  de tu {formatBpsPercent(savings.shareBps)}.
                </p>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <p className="text-[11px] font-bold tracking-wide text-muted uppercase">
                  Tasa de ahorro
                </p>
                <p className="mt-1 text-xl font-extrabold text-ink tabular">
                  {status.totals.savingsRatePct} %
                </p>
                <p className="mt-0.5 text-[11px] text-muted">de tu ingreso base</p>
              </div>
              <div className="rounded-2xl bg-surface-2 p-3.5">
                <p className="text-[11px] font-bold tracking-wide text-muted uppercase">
                  En tus metas
                </p>
                <p className="mt-1 text-xl font-extrabold text-ink tabular">
                  {formatDop(totalSaved, { decimals: 'never' })}
                </p>
                <p className="mt-0.5 text-[11px] text-muted">acumulado histórico</p>
              </div>
              <div className="col-span-2 flex items-start gap-2.5 rounded-2xl bg-savings-soft p-3.5 text-xs leading-relaxed text-savings-ink">
                <PiggyBank className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>
                  Los aportes a metas y los gastos de categorías de Ahorro (fondo de emergencia,
                  pago extra de deudas) cuentan como uso de este sobre.
                </p>
              </div>
            </div>
          </div>

          {savingsAlert ? (
            <Callout tone="warning" className="mt-5">
              {savingsAlert}{' '}
              {status.suggestions.find((item) => item.code === 'SAVINGS_TOPUP')?.message ?? ''}
            </Callout>
          ) : null}
        </section>
      )}

      {/* ── Metas ── */}
      <section aria-label="Tus metas">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-ink">Tus metas</h2>
            <p className="mt-0.5 text-xs text-muted">
              {goals.length === 0
                ? 'Cada meta tiene su propio progreso.'
                : `${goals.length} ${goals.length === 1 ? 'meta' : 'metas'} en curso o completadas.`}
            </p>
          </div>
        </div>

        {goalsQuery.isLoading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-60 rounded-3xl" />
            <Skeleton className="h-60 rounded-3xl" />
          </div>
        ) : goalsQuery.isError ? (
          <ErrorState
            message="No pudimos cargar tus metas."
            onRetry={() => void goalsQuery.refetch()}
          />
        ) : !hasAnyGoals ? (
          <div className="card">
            <EmptyState
              icon={Target}
              title="Aún no tienes metas de ahorro"
              description={`Empieza por un fondo de emergencia de ${EMERGENCY_FUND_MONTHS} meses de tus necesidades${
                suggestedEmergencyCents > 0
                  ? ` (${formatDop(suggestedEmergencyCents, { decimals: 'never' })})`
                  : ''
              }. Ahorrar con un destino claro es mucho más fácil.`}
              action={
                <Button icon={Plus} onClick={() => openNewGoal(true)}>
                  Crear fondo de emergencia
                </Button>
              }
            />
          </div>
        ) : goals.length === 0 ? (
          <div className="card">
            <EmptyState
              icon={Target}
              title="No tienes metas activas"
              description="Crea una nueva meta o reactiva una archivada para seguir ahorrando."
              action={
                <Button icon={Plus} onClick={() => openNewGoal(true)}>
                  Crear una meta
                </Button>
              }
            />
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {goals.map((goal) => (
              <GoalCard
                key={goal.id}
                goal={goal}
                expanded={Boolean(expanded[goal.id])}
                onToggle={() =>
                  setExpanded((current) => ({ ...current, [goal.id]: !current[goal.id] }))
                }
                onContribute={() => setContributionGoalId(goal.id)}
                onEdit={() => setGoalSheet({ open: true, goal })}
                onDeleteContribution={(contribution) =>
                  setToDelete({ goalId: goal.id, goalName: goal.name, contribution })
                }
              />
            ))}
          </div>
        )}

        {/* Archivadas */}
        {archivedGoals.length > 0 ? (
          <div className="mt-6">
            <button
              type="button"
              onClick={() => setShowArchived((value) => !value)}
              aria-expanded={showArchived}
              className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-[13px] font-bold text-ink-soft transition hover:bg-surface-2"
            >
              <Archive className="size-4" aria-hidden="true" />
              Metas archivadas ({archivedGoals.length})
              {showArchived ? (
                <ChevronUp className="size-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="size-4" aria-hidden="true" />
              )}
            </button>
            {showArchived ? (
              <div className="mt-3 grid gap-4 lg:grid-cols-2">
                {archivedGoals.map((goal) => (
                  <GoalCard
                    key={goal.id}
                    goal={goal}
                    expanded={Boolean(expanded[goal.id])}
                    onToggle={() =>
                      setExpanded((current) => ({ ...current, [goal.id]: !current[goal.id] }))
                    }
                    onContribute={() => setContributionGoalId(goal.id)}
                    onEdit={() => setGoalSheet({ open: true, goal })}
                    onDeleteContribution={(contribution) =>
                      setToDelete({ goalId: goal.id, goalName: goal.name, contribution })
                    }
                  />
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <GoalSheet
        open={goalSheet.open}
        onClose={() => setGoalSheet((current) => ({ ...current, open: false }))}
        goal={goalSheet.goal}
        initial={goalSheet.initial}
      />

      <ContributionSheet
        open={Boolean(contributionGoal)}
        onClose={() => setContributionGoalId(null)}
        goal={contributionGoal}
      />

      <ConfirmDialog
        open={Boolean(toDelete)}
        title="¿Eliminar este aporte?"
        description={
          toDelete ? (
            <>
              Se eliminará el aporte de{' '}
              <span className="font-bold text-ink">
                {formatDop(toDelete.contribution.amountCents)}
              </span>{' '}
              del {shortDate(toDelete.contribution.date)} a «{toDelete.goalName}». El avance de la
              meta y tu sobre de Ahorro de ese mes se recalcularán.
            </>
          ) : (
            ''
          )
        }
        confirmLabel={deleteContribution.isPending ? 'Eliminando…' : 'Sí, eliminar'}
        loading={deleteContribution.isPending}
        onConfirm={() => void handleDeleteContribution()}
        onClose={() => setToDelete(null)}
      />
    </div>
  );
}

function GoalCard({
  goal,
  expanded,
  onToggle,
  onContribute,
  onEdit,
  onDeleteContribution,
}: {
  goal: GoalDTO;
  expanded: boolean;
  onToggle: () => void;
  onContribute: () => void;
  onEdit: () => void;
  onDeleteContribution: (contribution: GoalContributionDTO) => void;
}) {
  const archived = goal.status === 'ARCHIVED';
  const completed = goal.status === 'COMPLETED';
  const ringColor = archived
    ? 'var(--line-strong)'
    : completed
      ? 'var(--savings)'
      : 'var(--savings)';

  return (
    <article className={cn('card flex flex-col p-5', archived && 'opacity-80')}>
      <div className="flex items-start gap-3">
        <span
          className={cn(
            'flex size-11 shrink-0 items-center justify-center rounded-full',
            archived ? 'bg-surface-2 text-muted' : 'bg-savings-soft text-savings-ink',
          )}
        >
          <CategoryIcon name={goal.icon} className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-extrabold text-ink">{goal.name}</h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            {completed ? (
              <span className="chip bg-savings-soft px-2 py-0.5 text-[10.5px] text-savings-ink">
                Meta cumplida
              </span>
            ) : archived ? (
              <span className="chip bg-surface-2 px-2 py-0.5 text-[10.5px] text-muted">
                Archivada
              </span>
            ) : (
              <span className="chip bg-needs-soft px-2 py-0.5 text-[10.5px] text-needs-ink">
                En curso
              </span>
            )}
            {goal.deadline ? (
              <span className="text-[11px] text-muted">
                Para el {longDateWithYear(goal.deadline)}
              </span>
            ) : (
              <span className="text-[11px] text-muted">Sin fecha límite</span>
            )}
          </div>
        </div>
        <button
          type="button"
          className="icon-btn size-9"
          aria-label={`Editar meta ${goal.name}`}
          title="Editar meta"
          onClick={onEdit}
        >
          <Pencil className="size-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <ProgressRing pct={goal.pct / 100} size={84} stroke={9} color={ringColor}>
          <span className="text-[15px] font-extrabold text-ink tabular">
            {Math.round(goal.pct)} %
          </span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="text-[24px] leading-tight font-extrabold text-ink tabular">
            {formatDop(goal.savedCents, { decimals: 'never' })}
          </p>
          <p className="text-xs text-muted tabular">
            de {formatDop(goal.targetCents, { decimals: 'never' })}
          </p>
          <p
            className={cn(
              'mt-1 text-[13px] font-semibold',
              completed ? 'text-savings-ink' : 'text-ink-soft',
            )}
          >
            {completed
              ? '¡Meta cumplida! Puedes subir la meta o archivarla.'
              : goal.remainingCents > 0
                ? `Faltan ${formatDop(goal.remainingCents, { decimals: 'never' })}`
                : 'Meta cubierta'}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-2xl bg-surface-2 p-3">
          <p className="font-bold tracking-wide text-muted uppercase text-[10.5px]">Este mes</p>
          <p className="mt-0.5 text-sm font-extrabold text-ink tabular">
            {formatDop(goal.contributedThisMonthCents, { decimals: 'never' })}
          </p>
        </div>
        <div className="rounded-2xl bg-surface-2 p-3">
          <p className="font-bold tracking-wide text-muted uppercase text-[10.5px]">
            Aporte sugerido
          </p>
          <p className="mt-0.5 text-sm font-extrabold text-ink tabular">
            {goal.suggestedMonthlyCents !== null && !completed && !archived
              ? `${formatDop(goal.suggestedMonthlyCents, { decimals: 'never' })} / mes`
              : completed
                ? 'Completada'
                : archived
                  ? 'Archivada'
                  : '—'}
          </p>
        </div>
      </div>

      {goal.status === 'ACTIVE' && goal.suggestedMonthlyCents !== null && goal.deadline ? (
        <p className="mt-2 text-[11px] leading-relaxed text-muted">
          Para llegar el {longDateWithYear(goal.deadline)}, aporta al menos{' '}
          {formatDop(goal.suggestedMonthlyCents, { decimals: 'never' })} al mes.
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {!archived ? (
          <Button size="sm" icon={Plus} onClick={onContribute}>
            Aportar
          </Button>
        ) : (
          <Button size="sm" variant="secondary" icon={Pencil} onClick={onEdit}>
            Reactivar o editar
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={onToggle}
          aria-expanded={expanded}
          icon={expanded ? ChevronUp : ChevronDown}
        >
          Aportes ({goal.contributions.length})
        </Button>
      </div>

      {expanded ? (
        <div className="animate-fade-in mt-3 rounded-2xl border border-line bg-canvas p-3">
          {goal.contributions.length === 0 ? (
            <p className="py-2 text-center text-xs text-muted">
              Todavía no hay aportes a esta meta.
            </p>
          ) : (
            <ul className="divide-y divide-line/70">
              {goal.contributions.slice(0, 12).map((contribution) => (
                <li key={contribution.id} className="flex items-center gap-2.5 py-2">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-savings-soft text-savings-ink">
                    <PiggyBank className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-bold text-ink tabular">
                      +{formatDop(contribution.amountCents)}
                    </p>
                    <p className="truncate text-[11px] text-muted">
                      {shortDate(contribution.date)}
                      {contribution.note ? ` · ${contribution.note}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="icon-btn size-8 text-muted hover:text-danger-ink"
                    aria-label={`Eliminar aporte de ${formatDop(contribution.amountCents)}`}
                    onClick={() => onDeleteContribution(contribution)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </button>
                </li>
              ))}
              {goal.contributions.length > 12 ? (
                <li className="pt-2 text-center text-[11px] text-muted">
                  Mostrando los 12 aportes más recientes de {goal.contributions.length}.
                </li>
              ) : null}
            </ul>
          )}
        </div>
      ) : null}
    </article>
  );
}
