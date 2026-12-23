import {
  BUCKETS,
  BUCKET_META,
  dateInMonthClamped,
  diffDays,
  formatBpsPercent,
  formatDop,
  formatRuleLabel,
  type Bucket,
  type CategorySpendingDTO,
  type FixedExpenseDTO,
} from '@ahorritosrd/shared';
import {
  ArrowDownLeft,
  CalendarClock,
  Check,
  Pencil,
  PiggyBank,
  Plus,
  Repeat,
  Undo2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuickAdd } from '../components/AppLayout';
import { FixedExpenseSheet } from '../components/FixedExpenseSheet';
import { TransactionSheet, type TransactionInitial } from '../components/TransactionSheet';
import { useToast } from '../components/Toast';
import {
  Button,
  Callout,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  MonthNav,
  ProgressBar,
  Skeleton,
  cn,
} from '../components/ui';
import { ProgressRing } from '../components/charts';
import {
  currentMonthKey,
  cycleSubtitle,
  cycleTitle,
  monthTitle,
  shortDate,
  todayISO,
} from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { useBudgetStatus, useDeleteTransaction } from '../lib/queries';
import {
  BUCKET_CHIP,
  BUCKET_COLOR,
  BUCKET_ICON_BG,
  bucketColorForStatus,
  bucketStatusLabel,
} from '../lib/status';

export function BudgetPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const quickAdd = useQuickAdd();
  const currentMonth = currentMonthKey();
  const today = todayISO();

  const [month, setMonth] = useState(currentMonth);
  const query = useBudgetStatus(month);
  const deleteTransaction = useDeleteTransaction();

  const [payInitial, setPayInitial] = useState<TransactionInitial | null>(null);
  const [fixedSheet, setFixedSheet] = useState<{ open: boolean; fixed: FixedExpenseDTO | null }>({
    open: false,
    fixed: null,
  });
  const [undoTarget, setUndoTarget] = useState<FixedExpenseDTO | null>(null);

  const data = query.data;
  const status = data?.status;

  const categoriesByBucket = useMemo(() => {
    const groups: Record<Bucket, CategorySpendingDTO[]> = { NEEDS: [], WANTS: [], SAVINGS: [] };
    for (const item of data?.byCategory ?? []) groups[item.bucket].push(item);
    return groups;
  }, [data?.byCategory]);

  function startPaying(fixed: FixedExpenseDTO) {
    const date = month === currentMonth ? today : dateInMonthClamped(month, fixed.dueDay);
    setPayInitial({
      type: 'EXPENSE',
      amountCents: fixed.amountCents,
      categoryId: fixed.categoryId,
      fixedExpenseId: fixed.id,
      fixedName: fixed.name,
      date,
    });
  }

  async function handleUndo() {
    if (!undoTarget?.paidTransactionId) return;
    try {
      await deleteTransaction.mutateAsync(undoTarget.paidTransactionId);
      toast('Pago deshecho. El fijo vuelve a estar reservado en tu sobre.', { tone: 'success' });
      setUndoTarget(null);
    } catch {
      setUndoTarget(null);
      toast('No pudimos deshacer el pago. Intenta de nuevo.', { tone: 'error' });
    }
  }

  const activeFixed = (data?.fixedExpenses ?? []).filter((fixed) => fixed.active);
  const monthlyFixedTotal = activeFixed.reduce((sum, fixed) => sum + fixed.amountCents, 0);

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">
            Presupuesto
          </h1>
          <p className="mt-1 text-sm text-muted">
            Tus tres sobres, tus gastos fijos y en qué se va cada peso.
          </p>
        </div>
        <MonthNav
          month={month}
          onChange={setMonth}
          canGoNext={month < currentMonth}
          currentMonth={currentMonth}
        />
      </header>

      {query.isLoading ? (
        <BudgetSkeleton />
      ) : query.isError || !data || !status ? (
        <ErrorState
          message="No pudimos cargar tu presupuesto de este mes."
          onRetry={() => void query.refetch()}
        />
      ) : (
        <div className="space-y-6">
          {!status.isCurrentMonth ? (
            <Callout tone="neutral">
              Estás viendo <span className="font-bold">{monthTitle(month)}</span>, un mes cerrado.
              Los gastos fijos que quedaron sin pagar siguen contando como reservados en su sobre.
            </Callout>
          ) : null}

          {/* ── Regla, ingreso y ciclo ── */}
          <section className="card p-5 sm:p-6" aria-label="Tu regla y tu ciclo">
            <div className="grid gap-5 lg:grid-cols-[1.15fr_1fr] lg:gap-7">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-ink">Tu regla de reparto</h2>
                  <button
                    type="button"
                    className="text-xs font-bold text-needs-ink underline-offset-2 hover:underline"
                    onClick={() => navigate('/ajustes?tab=regla')}
                  >
                    Cambiar en Ajustes
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap items-end gap-x-3 gap-y-1">
                  <p className="text-3xl font-extrabold tracking-tight text-ink">
                    {formatRuleLabel(status.rule)}
                  </p>
                  <span className="chip mb-1 bg-surface-2 text-ink-soft">
                    {status.rule.needsBps === 5000 &&
                    status.rule.wantsBps === 3000 &&
                    status.rule.savingsBps === 2000
                      ? 'Estricta 50/30/20'
                      : 'Ajustada a tus fijos'}
                  </span>
                </div>

                <div className="mt-4 space-y-3">
                  {BUCKETS.map((bucket) => {
                    const b = status.buckets[bucket];
                    return (
                      <div key={bucket}>
                        <div className="mb-1.5 flex items-baseline justify-between gap-2 text-[13px]">
                          <span className="flex items-center gap-2 font-bold text-ink">
                            <span
                              className="size-2.5 rounded-full"
                              style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                              aria-hidden="true"
                            />
                            {BUCKET_META[bucket].label}
                            <span className="font-semibold text-muted">
                              {formatBpsPercent(b.shareBps)}
                            </span>
                          </span>
                          <span className="font-extrabold text-ink tabular">
                            {formatDop(b.allocatedCents)}
                          </span>
                        </div>
                        <ProgressBar
                          value={b.allocatedCents / Math.max(1, status.income.basisCents)}
                          color={BUCKET_COLOR[bucket]}
                          className="h-1.5"
                          label={`Porcentaje de ${BUCKET_META[bucket].label}`}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-2xl bg-surface-2 px-3.5 py-3 text-xs text-muted">
                  <span>
                    Ingreso base:{' '}
                    <span className="font-extrabold text-ink tabular">
                      {formatDop(status.income.basisCents)}
                    </span>
                  </span>
                  <span>
                    Recibido este mes:{' '}
                    <span className="font-bold text-ink-soft tabular">
                      {formatDop(status.income.receivedCents)}
                    </span>
                  </span>
                  {status.income.basisCents !== status.income.expectedCents ? (
                    <span>
                      Esperado en tu perfil:{' '}
                      <span className="font-bold text-ink-soft tabular">
                        {formatDop(status.income.expectedCents)}
                      </span>
                    </span>
                  ) : null}
                  {status.isCurrentMonth ? (
                    <button
                      type="button"
                      className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-savings-ink transition hover:bg-savings-soft"
                      onClick={() =>
                        quickAdd.openCreate({
                          type: 'INCOME',
                          date: month === currentMonth ? today : dateInMonthClamped(month, 1),
                        })
                      }
                    >
                      <ArrowDownLeft className="size-3.5" aria-hidden="true" />
                      Registrar ingreso
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Ciclo de cobro */}
              <div className="rounded-2xl bg-surface-2 p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-muted uppercase">
                    <CalendarClock className="size-3.5" aria-hidden="true" />
                    Tu ciclo de cobro
                  </p>
                  <span
                    className={cn(
                      'chip',
                      status.isCurrentMonth
                        ? 'bg-needs-soft text-needs-ink'
                        : 'bg-surface text-ink-soft',
                    )}
                  >
                    {cycleTitle(status)}
                  </span>
                </div>
                <p className="mt-2 text-lg font-extrabold text-ink">{cycleSubtitle(status)}</p>
                {status.isCurrentMonth ? (
                  <>
                    <ProgressBar
                      value={
                        status.cycle.daysLeft /
                        Math.max(1, diffDays(status.cycle.start, status.cycle.end) + 1)
                      }
                      color="var(--needs)"
                      className="mt-3 h-1.5"
                      label="Días que quedan del ciclo"
                    />
                    {status.cycle.count > 1 ? (
                      <p className="mt-3 text-xs leading-relaxed text-muted">
                        Cada quincena recibes aproximadamente{' '}
                        <span className="font-bold text-ink-soft">
                          {formatDop(Math.round(status.income.basisCents / 2), {
                            decimals: 'never',
                          })}
                        </span>
                        , así que tu quincena se reparte así:
                      </p>
                    ) : (
                      <p className="mt-3 text-xs leading-relaxed text-muted">
                        Recibes{' '}
                        <span className="font-bold text-ink-soft">
                          {formatDop(status.income.basisCents, { decimals: 'never' })}
                        </span>{' '}
                        una vez al mes, así que tu ingreso se reparte así. El sobre de Ahorro es tu
                        pago a ti mismo: apártalo primero.
                      </p>
                    )}
                  </>
                ) : (
                  <p className="mt-2 text-xs leading-relaxed text-muted">
                    Mes cerrado: los números reflejan lo que realmente ocurrió con el ingreso
                    recibido.
                  </p>
                )}

                {status.isCurrentMonth ? (
                  <div className="mt-3 space-y-1.5">
                    {BUCKETS.map((bucket) => (
                      <div
                        key={bucket}
                        className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-[13px]"
                      >
                        <span className="flex items-center gap-2 font-semibold text-ink-soft">
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                            aria-hidden="true"
                          />
                          {BUCKET_META[bucket].shortLabel}
                        </span>
                        <span className="flex items-baseline gap-1.5">
                          <span className="font-extrabold text-ink tabular">
                            {formatDop(
                              status.cycle.count > 1
                                ? Math.floor(status.buckets[bucket].allocatedCents / 2)
                                : status.buckets[bucket].allocatedCents,
                              { decimals: 'never' },
                            )}
                          </span>
                          <span className="text-[11px] font-semibold text-muted">
                            {status.cycle.count > 1 ? 'quincena' : 'al mes'}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          </section>

          {/* ── Tarjetas de sobres ── */}
          <section aria-label="Tus sobres">
            <h2 className="mb-3 text-base font-extrabold text-ink">
              Tus sobres en {monthTitle(month).toLowerCase()}
            </h2>
            <div className="grid gap-4 lg:grid-cols-3">
              {BUCKETS.map((bucket) => (
                <BucketCard
                  key={bucket}
                  bucket={bucket}
                  status={status.buckets[bucket]}
                  isCurrentMonth={status.isCurrentMonth}
                  savingsRatePct={status.totals.savingsRatePct}
                  onGoSavings={() => navigate('/ahorro')}
                />
              ))}
            </div>
          </section>

          {/* ── Gasto por categoría ── */}
          <section className="card p-5 sm:p-6" aria-label="Gasto por categoría">
            <div className="mb-4">
              <h2 className="text-base font-extrabold text-ink">¿En qué se fue?</h2>
              <p className="mt-0.5 text-xs text-muted">
                Gasto por categoría en {monthTitle(month).toLowerCase()}, de mayor a menor.
              </p>
            </div>
            <div className="grid gap-6 lg:grid-cols-3">
              {BUCKETS.map((bucket) => {
                const rows = categoriesByBucket[bucket];
                const total = rows.reduce((sum, row) => sum + row.spentCents, 0);
                return (
                  <div key={bucket} className="min-w-0">
                    <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-line pb-2">
                      <span className="flex items-center gap-2 text-[13px] font-extrabold text-ink">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                          aria-hidden="true"
                        />
                        {BUCKET_META[bucket].shortLabel}
                      </span>
                      <span className="text-[13px] font-extrabold text-ink-soft tabular">
                        {formatDop(total, { decimals: 'never' })}
                      </span>
                    </div>
                    {rows.length === 0 ? (
                      <p className="rounded-2xl bg-surface-2 px-3.5 py-3 text-xs text-muted">
                        {bucket === 'SAVINGS'
                          ? 'Aún no has apartado dinero este mes. Los aportes a metas cuentan aquí.'
                          : 'Sin gastos en este sobre.'}
                      </p>
                    ) : (
                      <ul className="space-y-3">
                        {rows.map((row) => {
                          const share = total > 0 ? row.spentCents / total : 0;
                          return (
                            <li key={`${row.categoryId}-${row.bucket}`}>
                              <div className="flex items-center gap-2.5">
                                <span
                                  className={cn(
                                    'flex size-8 shrink-0 items-center justify-center rounded-full',
                                    BUCKET_ICON_BG[bucket],
                                  )}
                                >
                                  <CategoryIcon name={row.icon} className="size-4" />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[13px] font-bold text-ink">
                                    {row.name}
                                  </p>
                                  <p className="text-[11px] text-muted">
                                    {row.count} {row.count === 1 ? 'movimiento' : 'movimientos'} ·{' '}
                                    {Math.round(share * 100)} %
                                  </p>
                                </div>
                                <span className="shrink-0 text-[13px] font-extrabold text-ink tabular">
                                  {formatDop(row.spentCents)}
                                </span>
                              </div>
                              <ProgressBar
                                value={share}
                                color={BUCKET_COLOR[bucket]}
                                className="mt-1.5 ml-[42px] h-1 w-[calc(100%-42px)]"
                              />
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* ── Gastos fijos ── */}
          <section aria-label="Gastos fijos">
            <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-ink">Gastos fijos</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {activeFixed.length > 0
                    ? `${activeFixed.length} ${activeFixed.length === 1 ? 'activo' : 'activos'} · ${formatDop(monthlyFixedTotal, { decimals: 'never' })} al mes. Se reservan en su sobre hasta que los pagas.`
                    : 'Los pagos que llegan cada mes: alquiler, servicios, suscripciones…'}
                </p>
              </div>
              <Button
                variant="secondary"
                icon={Plus}
                onClick={() => setFixedSheet({ open: true, fixed: null })}
              >
                Nuevo gasto fijo
              </Button>
            </div>

            {data.fixedExpenses.length === 0 ? (
              <div className="card">
                <EmptyState
                  icon={Repeat}
                  title="Aún no tienes gastos fijos"
                  description="Agrega el alquiler, la luz, internet o tus suscripciones. Los reservamos dentro de su sobre para que sepas cuánto te queda realmente disponible."
                  action={
                    <Button icon={Plus} onClick={() => setFixedSheet({ open: true, fixed: null })}>
                      Agregar gasto fijo
                    </Button>
                  }
                />
              </div>
            ) : (
              <ul className="card divide-y divide-line/70 overflow-hidden">
                {data.fixedExpenses.map((fixed) => (
                  <FixedRow
                    key={fixed.id}
                    fixed={fixed}
                    onPay={() => startPaying(fixed)}
                    onEdit={() => setFixedSheet({ open: true, fixed })}
                    onUndo={() => setUndoTarget(fixed)}
                  />
                ))}
              </ul>
            )}
            <p className="mt-2.5 px-1 text-[11px] leading-relaxed text-muted">
              Un gasto fijo pendiente cuenta como reservado en su sobre. Al pagarlo se convierte en
              un gasto real; si pagas un monto distinto, solo se descuenta lo pagado y el resto
              vuelve a quedar disponible.
            </p>
          </section>
        </div>
      )}

      {/* Pagar gasto fijo (reutiliza el formulario de movimientos) */}
      <TransactionSheet
        open={Boolean(payInitial)}
        onClose={() => setPayInitial(null)}
        initial={payInitial ?? undefined}
      />

      <FixedExpenseSheet
        open={fixedSheet.open}
        onClose={() => setFixedSheet({ open: false, fixed: null })}
        fixed={fixedSheet.fixed}
      />

      <ConfirmDialog
        open={Boolean(undoTarget)}
        title="¿Deshacer el pago?"
        description={
          undoTarget ? (
            <>
              Se eliminará el movimiento que pagó{' '}
              <span className="font-bold text-ink">{undoTarget.name}</span>
              {undoTarget.paidDate ? ` el ${shortDate(undoTarget.paidDate)}` : ''}. El gasto fijo
              volverá a quedar reservado en su sobre.
            </>
          ) : (
            ''
          )
        }
        confirmLabel={deleteTransaction.isPending ? 'Deshaciendo…' : 'Sí, deshacer pago'}
        loading={deleteTransaction.isPending}
        onConfirm={() => void handleUndo()}
        onClose={() => setUndoTarget(null)}
      />
    </div>
  );
}

// ── Tarjeta de sobre ────────────────────────────────────────────────────
function BucketCard({
  bucket,
  status,
  isCurrentMonth,
  savingsRatePct,
  onGoSavings,
}: {
  bucket: Bucket;
  status: {
    shareBps: number;
    allocatedCents: number;
    spentCents: number;
    committedCents: number;
    availableCents: number;
    pctUsed: number;
    projectedCents: number;
    projectedPct: number;
    safeDailyCents: number | null;
    status: 'ON_TRACK' | 'WATCH' | 'OVER';
  };
  isCurrentMonth: boolean;
  savingsRatePct: number;
  onGoSavings: () => void;
}) {
  const meta = BUCKET_META[bucket];
  const usedCents =
    bucket === 'SAVINGS' ? status.spentCents : status.spentCents + status.committedCents;
  const ratio = status.allocatedCents > 0 ? usedCents / status.allocatedCents : 0;
  const color = bucketColorForStatus(bucket, status.status);
  const chipClass =
    status.status === 'ON_TRACK'
      ? 'bg-savings-soft text-savings-ink'
      : status.status === 'WATCH'
        ? 'bg-warning-soft text-warning-ink'
        : 'bg-danger-soft text-danger-ink';

  return (
    <article className="card flex flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className={cn(
              'flex size-10 items-center justify-center rounded-full',
              BUCKET_ICON_BG[bucket],
            )}
          >
            <CategoryIcon name={meta.icon} className="size-5" />
          </span>
          <div>
            <h3 className="text-[15px] font-extrabold text-ink">{meta.label}</h3>
            <p className="text-xs font-semibold text-muted">
              {formatBpsPercent(status.shareBps)} de tu ingreso
            </p>
          </div>
        </div>
        <span className={cn('chip shrink-0', chipClass)}>
          {bucketStatusLabel(bucket, status.status)}
        </span>
      </div>

      <div className="mt-4 flex items-center gap-4">
        <ProgressRing pct={ratio} size={78} stroke={8} color={color}>
          <span className="text-sm font-extrabold text-ink tabular">{status.pctUsed} %</span>
        </ProgressRing>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold tracking-wide text-muted uppercase">
            {status.availableCents < 0 ? 'Excedido por' : 'Disponible'}
          </p>
          <p
            className={cn(
              'truncate text-[22px] leading-tight font-extrabold tabular',
              status.availableCents < 0 ? 'text-danger-ink' : 'text-ink',
            )}
          >
            {formatDop(Math.abs(status.availableCents), { decimals: 'never' })}
          </p>
          <p className="mt-0.5 text-xs text-muted tabular">
            Meta {formatDop(status.allocatedCents, { decimals: 'never' })}
          </p>
        </div>
      </div>

      <dl className="mt-4 space-y-2 border-t border-line pt-3.5 text-[13px]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted">{bucket === 'SAVINGS' ? 'Ahorrado y aportes' : 'Gastado'}</dt>
          <dd className="font-bold text-ink tabular">{formatDop(status.spentCents)}</dd>
        </div>
        {bucket !== 'SAVINGS' ? (
          <div className="flex items-center justify-between gap-2">
            <dt className="text-muted">Reservado para fijos</dt>
            <dd className="font-bold text-ink tabular">{formatDop(status.committedCents)}</dd>
          </div>
        ) : null}
        {bucket !== 'SAVINGS' && isCurrentMonth ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Puedes gastar al día</dt>
              <dd className="font-extrabold text-ink tabular">
                {formatDop(status.safeDailyCents ?? 0, { decimals: 'never' })}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Proyección al cierre</dt>
              <dd
                className={cn(
                  'font-bold tabular',
                  status.projectedCents > status.allocatedCents && status.allocatedCents > 0
                    ? 'text-danger-ink'
                    : 'text-ink',
                )}
              >
                {formatDop(status.projectedCents, { decimals: 'never' })}
              </dd>
            </div>
          </>
        ) : null}
        {bucket === 'SAVINGS' ? (
          <>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Tasa de ahorro del mes</dt>
              <dd className="font-extrabold text-ink tabular">{savingsRatePct} %</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-muted">Meta de ahorro</dt>
              <dd className="font-bold text-ink tabular">{formatBpsPercent(status.shareBps)}</dd>
            </div>
          </>
        ) : null}
      </dl>

      {bucket === 'SAVINGS' ? (
        <button
          type="button"
          onClick={onGoSavings}
          className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-full bg-savings-soft px-3.5 py-2 text-[13px] font-bold text-savings-ink transition hover:brightness-95"
        >
          <PiggyBank className="size-4" aria-hidden="true" />
          Ir a mis metas de ahorro
        </button>
      ) : null}
    </article>
  );
}

// ── Fila de gasto fijo ──────────────────────────────────────────────────
function FixedRow({
  fixed,
  onPay,
  onEdit,
  onUndo,
}: {
  fixed: FixedExpenseDTO;
  onPay: () => void;
  onEdit: () => void;
  onUndo: () => void;
}) {
  const bucket = fixed.category.bucket;
  return (
    <li
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5',
        !fixed.active && 'opacity-60',
      )}
    >
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full',
          bucket ? BUCKET_ICON_BG[bucket] : 'bg-surface-2 text-muted',
        )}
      >
        <CategoryIcon name={fixed.category.icon} className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-bold text-ink">{fixed.name}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
          <span>{fixed.category.name}</span>
          <span aria-hidden="true">·</span>
          <span>Vence el día {fixed.dueDay}</span>
          {bucket ? (
            <span
              className={cn(
                'rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                BUCKET_CHIP[bucket],
              )}
            >
              {BUCKET_META[bucket].shortLabel}
            </span>
          ) : null}
          {fixed.paidThisMonth && fixed.paidDate ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-savings-ink">
                Pagado el {shortDate(fixed.paidDate)}
              </span>
            </>
          ) : null}
        </p>
      </div>

      <div className="ml-auto flex items-center gap-1.5">
        <span className="mr-1 text-sm font-extrabold text-ink tabular">
          {formatDop(fixed.amountCents, { decimals: 'never' })}
        </span>
        {!fixed.active ? (
          <span className="chip bg-surface-2 text-muted">Inactivo</span>
        ) : fixed.paidThisMonth ? (
          <>
            <span className="chip bg-savings-soft text-savings-ink">
              <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
              Pagado
            </span>
            <Button variant="ghost" size="sm" icon={Undo2} onClick={onUndo}>
              Deshacer
            </Button>
          </>
        ) : (
          <Button variant="secondary" size="sm" onClick={onPay}>
            Pagar
          </Button>
        )}
        <button
          type="button"
          className="icon-btn size-9"
          aria-label={`Editar ${fixed.name}`}
          title="Editar gasto fijo"
          onClick={onEdit}
        >
          <Pencil className="size-4" aria-hidden="true" />
        </button>
      </div>
    </li>
  );
}

function BudgetSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-64 rounded-3xl" />
      <div className="grid gap-4 lg:grid-cols-3">
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </div>
      <Skeleton className="h-64 rounded-3xl" />
    </div>
  );
}
