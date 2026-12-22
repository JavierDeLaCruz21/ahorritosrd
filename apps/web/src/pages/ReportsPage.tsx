import {
  BUCKETS,
  BUCKET_META,
  DEFAULT_RULE,
  allocateIncome,
  centsToInputValue,
  formatDop,
  parseAmountToCents,
  simulateWhatIf,
  type Bucket,
  type ReportMonthDTO,
  type TransactionDTO,
} from '@ahorritosrd/shared';
import { ArrowDownRight, ChartColumn, Lightbulb, Sparkles, TrendingUp } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { MonthlySpendChart, SavingsRateChart } from '../components/charts';
import {
  Callout,
  ErrorState,
  MoneyInput,
  ProgressBar,
  Segmented,
  Skeleton,
  cn,
} from '../components/ui';
import { currentMonthKey, monthShortTitle, monthTitle } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { useBudgetStatus, useInfiniteTransactions, useReports, useSession } from '../lib/queries';
import {
  BUCKET_COLOR,
  BUCKET_ICON_BG,
  HEALTH_META,
  bucketColorForStatus,
  bucketStatusLabel,
} from '../lib/status';

type RangeKey = '6' | '12';
type HorizonKey = '6' | '12' | '24';

export function ReportsPage() {
  const session = useSession();
  const budgetQuery = useBudgetStatus();
  const [rangeKey, setRangeKey] = useState<RangeKey>('6');
  const range = Number(rangeKey) as 6 | 12;
  const reportQuery = useReports(range);

  const [selectedMonth, setSelectedMonth] = useState<string | null>(null);
  const months = useMemo(() => reportQuery.data?.months ?? [], [reportQuery.data?.months]);
  const latestMonth = months[months.length - 1]?.month ?? currentMonthKey();
  const activeMonth =
    selectedMonth && months.some((month) => month.month === selectedMonth)
      ? selectedMonth
      : latestMonth;
  const activeSummary = months.find((month) => month.month === activeMonth) ?? null;

  const monthTxQuery = useInfiniteTransactions(
    { month: activeMonth, type: 'EXPENSE', limit: 100 },
    { enabled: months.length > 0 },
  );

  const periodStats = useMemo(() => {
    const totalSaved = months.reduce((sum, month) => sum + month.savedCents, 0);
    const totalBasis = months.reduce((sum, month) => sum + month.basisCents, 0);
    const avgRate = totalBasis > 0 ? Math.round((totalSaved / totalBasis) * 10000) / 100 : 0;
    const goodMonths = months.filter((month) => month.health === 'GOOD').length;
    const best = months.reduce<ReportMonthDTO | null>(
      (top, month) => (top === null || month.savingsRatePct > top.savingsRatePct ? month : top),
      null,
    );
    return { totalSaved, avgRate, goodMonths, best };
  }, [months]);

  const monthCategories = useMemo(() => {
    const items = monthTxQuery.data?.pages.flatMap((page) => page.items) ?? [];
    const groups = new Map<
      string,
      { key: string; name: string; icon: string; bucket: Bucket; spentCents: number; count: number }
    >();
    for (const tx of items as TransactionDTO[]) {
      const bucket: Bucket = tx.bucket ?? tx.category.bucket ?? 'NEEDS';
      const key = `${tx.categoryId}:${bucket}`;
      const current = groups.get(key);
      if (current) {
        current.spentCents += tx.amountCents;
        current.count += 1;
      } else {
        groups.set(key, {
          key,
          name: tx.category.name,
          icon: tx.category.icon,
          bucket,
          spentCents: tx.amountCents,
          count: 1,
        });
      }
    }
    return [...groups.values()].sort((a, b) => b.spentCents - a.spentCents);
  }, [monthTxQuery.data]);

  // ── Simulador ¿Y si…? ──
  const profile = session.data?.profile;
  const rule = profile?.rule ?? DEFAULT_RULE;
  const basisIncomeCents =
    budgetQuery.data?.status.income.basisCents ?? profile?.monthlyNetIncomeCents ?? 0;
  const currentSavingsCents = useMemo(
    () =>
      (budgetQuery.data?.goals ?? [])
        .filter((goal) => goal.status !== 'ARCHIVED')
        .reduce((sum, goal) => sum + goal.savedCents, 0),
    [budgetQuery.data?.goals],
  );

  // `null` = aún no se edita: mostramos el ingreso base del mes en curso.
  const [incomeOverride, setIncomeOverride] = useState<string | null>(null);
  const [needsCutCents, setNeedsCutCents] = useState(0);
  const [wantsCutCents, setWantsCutCents] = useState(0);
  const [horizonKey, setHorizonKey] = useState<HorizonKey>('12');

  const incomeText =
    incomeOverride ?? (basisIncomeCents > 0 ? centsToInputValue(basisIncomeCents) : '');
  const incomeTouched = incomeOverride !== null;

  const simIncomeCents = parseAmountToCents(incomeText) ?? 0;
  const simAllocation = useMemo(() => {
    if (simIncomeCents <= 0) return null;
    try {
      return allocateIncome(simIncomeCents, rule);
    } catch {
      return null;
    }
  }, [simIncomeCents, rule]);

  const maxNeedsCut = simAllocation?.needsCents ?? 0;
  const maxWantsCut = simAllocation?.wantsCents ?? 0;
  const effectiveNeedsCut = Math.min(needsCutCents, maxNeedsCut);
  const effectiveWantsCut = Math.min(wantsCutCents, maxWantsCut);
  const horizon = Number(horizonKey);

  const whatIf = useMemo(() => {
    if (!simAllocation || simIncomeCents <= 0) return null;
    try {
      return simulateWhatIf({
        netMonthlyCents: simIncomeCents,
        rule,
        reductions: { needsCents: effectiveNeedsCut, wantsCents: effectiveWantsCut },
        months: horizon,
        currentSavingsCents,
      });
    } catch {
      return null;
    }
  }, [
    simAllocation,
    simIncomeCents,
    rule,
    effectiveNeedsCut,
    effectiveWantsCut,
    horizon,
    currentSavingsCents,
  ]);

  const sliderStep = 50_000; // RD$ 500

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">
            Reportes
          </h1>
          <p className="mt-1 text-sm text-muted">
            Tu historial con la regla 50/30/20 y un simulador para decidir con números.
          </p>
        </div>
        <Segmented
          ariaLabel="Rango de meses"
          value={rangeKey}
          onChange={setRangeKey}
          options={[
            { value: '6', label: '6 meses' },
            { value: '12', label: '12 meses' },
          ]}
        />
      </header>

      {reportQuery.isLoading ? (
        <ReportsSkeleton />
      ) : reportQuery.isError || months.length === 0 ? (
        <ErrorState
          message="No pudimos cargar tus reportes."
          onRetry={() => void reportQuery.refetch()}
        />
      ) : (
        <div className="space-y-5">
          {/* ── Indicadores del periodo ── */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard
              icon={TrendingUp}
              label="Ahorro del periodo"
              value={formatDop(periodStats.totalSaved, { decimals: 'never' })}
              sub={`${periodStats.avgRate} % de tu ingreso`}
            />
            <KpiCard
              icon={Sparkles}
              label="Tasa de ahorro promedio"
              value={`${periodStats.avgRate} %`}
              sub={
                periodStats.avgRate >= 20 ? 'Cumples la meta del 20 %' : 'Meta recomendada: 20 %'
              }
              accent={periodStats.avgRate >= 20 ? 'var(--savings-ink)' : 'var(--warning-ink)'}
            />
            <KpiCard
              icon={ChartColumn}
              label="Meses en orden"
              value={`${periodStats.goodMonths} de ${months.length}`}
              sub="con salud «Vas bien»"
            />
            <KpiCard
              icon={Lightbulb}
              label="Mejor mes"
              value={periodStats.best ? monthShortTitle(periodStats.best.month) : '—'}
              sub={periodStats.best ? `${periodStats.best.savingsRatePct} % ahorrado` : ''}
            />
          </div>

          {/* ── Gráficas ── */}
          <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
            <section className="card p-5 sm:p-6" aria-label="Historial de gastos por sobre">
              <div className="mb-4">
                <h2 className="text-base font-extrabold text-ink">Gastado vs. meta por sobre</h2>
                <p className="mt-0.5 text-xs text-muted">
                  Cada columna es un mes. El riel es tu meta y el relleno, lo usado (incluye fijos
                  reservados).
                </p>
              </div>
              <MonthlySpendChart months={months} />
            </section>
            <section className="card p-5 sm:p-6" aria-label="Tasa de ahorro mensual">
              <div className="mb-2">
                <h2 className="text-base font-extrabold text-ink">Tasa de ahorro mes a mes</h2>
                <p className="mt-0.5 text-xs text-muted">
                  Ahorro del mes (aportes a metas y gastos de Ahorro) ÷ ingreso base. La línea
                  punteada es tu meta del 20 %.
                </p>
              </div>
              <SavingsRateChart months={months} />
            </section>
          </div>

          {/* ── Detalle por mes ── */}
          <section className="card p-5 sm:p-6" aria-label="Detalle del mes">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-ink">Detalle del mes</h2>
                <p className="mt-0.5 text-xs text-muted">
                  Elige un mes para ver sus sobres y en qué se gastó.
                </p>
              </div>
            </div>

            <div className="no-scrollbar -mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-1">
              {months.map((month) => {
                const active = month.month === activeMonth;
                return (
                  <button
                    key={month.month}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectedMonth(month.month)}
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition',
                      active
                        ? 'border-ink bg-ink text-canvas'
                        : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:bg-surface-2',
                    )}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{
                        backgroundColor: active ? 'currentColor' : HEALTH_META[month.health].bar,
                      }}
                      aria-hidden="true"
                    />
                    {monthShortTitle(month.month)}
                  </button>
                );
              })}
            </div>

            {activeSummary ? (
              <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr] lg:gap-8">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-lg font-extrabold text-ink">
                      {monthTitle(activeSummary.month)}
                    </h3>
                    <span className={cn('chip', HEALTH_META[activeSummary.health].chip)}>
                      {HEALTH_META[activeSummary.health].short}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <MiniMetric
                      label="Recibido"
                      value={formatDop(activeSummary.incomeReceivedCents, { decimals: 'never' })}
                    />
                    <MiniMetric
                      label="Ingreso base"
                      value={formatDop(activeSummary.basisCents, { decimals: 'never' })}
                    />
                    <MiniMetric
                      label="Ahorrado"
                      value={formatDop(activeSummary.savedCents, { decimals: 'never' })}
                    />
                    <MiniMetric
                      label="Tasa ahorro"
                      value={`${activeSummary.savingsRatePct} %`}
                      accent={
                        activeSummary.savingsRatePct >= 20
                          ? 'var(--savings-ink)'
                          : 'var(--warning-ink)'
                      }
                    />
                  </div>

                  <div className="mt-4 space-y-3">
                    {BUCKETS.map((bucket) => {
                      const b = activeSummary.buckets[bucket];
                      const used = b.spentCents + b.committedCents;
                      const ratio = b.allocatedCents > 0 ? used / b.allocatedCents : 0;
                      return (
                        <div key={bucket} className="rounded-2xl bg-surface-2 p-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex items-center gap-2 text-[13px] font-extrabold text-ink">
                              <span
                                className="size-2.5 rounded-full"
                                style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                                aria-hidden="true"
                              />
                              {BUCKET_META[bucket].label}
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-muted tabular">
                                {b.pctUsed} %
                              </span>
                              <span
                                className={cn(
                                  'chip px-2 py-0.5 text-[10.5px]',
                                  b.status === 'ON_TRACK'
                                    ? 'bg-savings-soft text-savings-ink'
                                    : b.status === 'WATCH'
                                      ? 'bg-warning-soft text-warning-ink'
                                      : 'bg-danger-soft text-danger-ink',
                                )}
                              >
                                {bucketStatusLabel(bucket, b.status)}
                              </span>
                            </span>
                          </div>
                          <ProgressBar
                            value={ratio}
                            color={bucketColorForStatus(bucket, b.status)}
                            className="mt-2 h-2"
                            trackClassName="bg-surface"
                            label={`Uso de ${BUCKET_META[bucket].label}`}
                          />
                          <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 text-[11px] text-muted tabular">
                            <span>
                              Gastado {formatDop(b.spentCents, { decimals: 'never' })}
                              {b.committedCents > 0
                                ? ` + reservado ${formatDop(b.committedCents, { decimals: 'never' })}`
                                : ''}
                            </span>
                            <span>Meta {formatDop(b.allocatedCents, { decimals: 'never' })}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="text-sm font-extrabold text-ink">
                    Gastos por categoría en {monthTitle(activeSummary.month).toLowerCase()}
                  </h3>
                  {monthTxQuery.isLoading ? (
                    <div className="mt-3 space-y-2.5">
                      {[0, 1, 2, 3].map((index) => (
                        <Skeleton key={index} className="h-11 rounded-2xl" />
                      ))}
                    </div>
                  ) : monthTxQuery.isError ? (
                    <Callout tone="danger" className="mt-3">
                      No pudimos cargar los movimientos de este mes.
                    </Callout>
                  ) : monthCategories.length === 0 ? (
                    <p className="mt-3 rounded-2xl bg-surface-2 px-4 py-5 text-center text-xs text-muted">
                      No hay gastos registrados en este mes.
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-3">
                      {monthCategories.slice(0, 10).map((row) => {
                        const total = monthCategories.reduce(
                          (sum, item) => sum + item.spentCents,
                          0,
                        );
                        const share = total > 0 ? row.spentCents / total : 0;
                        return (
                          <li key={row.key}>
                            <div className="flex items-center gap-2.5">
                              <span
                                className={cn(
                                  'flex size-8 shrink-0 items-center justify-center rounded-full',
                                  BUCKET_ICON_BG[row.bucket],
                                )}
                              >
                                <CategoryIcon name={row.icon} className="size-4" />
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-[13px] font-bold text-ink">
                                  {row.name}
                                </p>
                                <p className="text-[11px] text-muted">
                                  {BUCKET_META[row.bucket].shortLabel} · {row.count}{' '}
                                  {row.count === 1 ? 'movimiento' : 'movimientos'}
                                </p>
                              </div>
                              <span className="shrink-0 text-[13px] font-extrabold text-ink tabular">
                                {formatDop(row.spentCents)}
                              </span>
                            </div>
                            <ProgressBar
                              value={share}
                              color={BUCKET_COLOR[row.bucket]}
                              className="mt-1.5 ml-[42px] h-1 w-[calc(100%-42px)]"
                            />
                          </li>
                        );
                      })}
                      {monthCategories.length > 10 ? (
                        <li className="text-[11px] text-muted">
                          Y {monthCategories.length - 10} categorías más con gastos menores.
                        </li>
                      ) : null}
                    </ul>
                  )}
                </div>
              </div>
            ) : null}
          </section>

          {/* ── Simulador ¿Y si…? ── */}
          <section className="card p-5 sm:p-6" aria-label="Simulador ¿Y si…?">
            <div className="mb-1 flex items-center gap-2">
              <span className="flex size-9 items-center justify-center rounded-full bg-savings-soft text-savings-ink">
                <Sparkles className="size-[18px]" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-ink">¿Y si recorto algunos gastos?</h2>
                <p className="text-xs text-muted">
                  Simula cuánto más podrías ahorrar sin cambiar tu regla de reparto.
                </p>
              </div>
            </div>

            <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_1fr] lg:gap-8">
              <div className="space-y-5">
                <div>
                  <label className="label" htmlFor="sim-income">
                    Ingreso neto mensual a simular
                  </label>
                  <MoneyInput
                    id="sim-income"
                    value={incomeText}
                    onValueChange={(value) => setIncomeOverride(value)}
                    placeholder="0"
                  />
                  {incomeTouchHint(incomeTouched, simAllocation !== null, incomeText)}
                </div>

                <CutSlider
                  id="sim-needs"
                  bucket="NEEDS"
                  label={`Recorte en ${BUCKET_META.NEEDS.shortLabel.toLowerCase()} variables`}
                  hint="Ej.: comer más en casa, revisar servicios, transporte."
                  value={effectiveNeedsCut}
                  max={maxNeedsCut}
                  step={sliderStep}
                  disabled={maxNeedsCut <= 0}
                  onChange={(value) => setNeedsCutCents(Math.min(value, maxNeedsCut))}
                />

                <CutSlider
                  id="sim-wants"
                  bucket="WANTS"
                  label={`Recorte en ${BUCKET_META.WANTS.shortLabel.toLowerCase()}`}
                  hint="Ej.: delivery, salidas, suscripciones que no usas."
                  value={effectiveWantsCut}
                  max={maxWantsCut}
                  step={sliderStep}
                  disabled={maxWantsCut <= 0}
                  onChange={(value) => setWantsCutCents(Math.min(value, maxWantsCut))}
                />

                <div>
                  <span className="label">Horizonte de la proyección</span>
                  <Segmented
                    ariaLabel="Horizonte en meses"
                    className="w-full"
                    value={horizonKey}
                    onChange={setHorizonKey}
                    options={[
                      { value: '6', label: '6 meses' },
                      { value: '12', label: '12 meses' },
                      { value: '24', label: '24 meses' },
                    ]}
                  />
                </div>
              </div>

              <div>
                {whatIf ? (
                  <div className="rounded-3xl bg-surface-2 p-4 sm:p-5">
                    <div className="grid grid-cols-2 gap-3">
                      <ScenarioBox
                        title="Como estás hoy"
                        monthlyCents={whatIf.baseline.monthlySavingsCents}
                        ratePct={whatIf.baseline.savingsRatePct}
                        projectedCents={whatIf.baseline.projectedCents}
                        horizon={whatIf.months}
                      />
                      <ScenarioBox
                        title="Con tu ajuste"
                        monthlyCents={whatIf.scenario.monthlySavingsCents}
                        ratePct={whatIf.scenario.savingsRatePct}
                        projectedCents={whatIf.scenario.projectedCents}
                        horizon={whatIf.months}
                        highlight
                      />
                    </div>

                    <div
                      className={cn(
                        'mt-4 flex items-start gap-2.5 rounded-2xl p-3.5 text-sm',
                        whatIf.deltaMonthlySavingsCents > 0
                          ? 'bg-savings-soft text-savings-ink'
                          : 'bg-surface text-ink-soft',
                      )}
                    >
                      <ArrowDownRight className="mt-0.5 size-[18px] shrink-0" aria-hidden="true" />
                      <p className="leading-relaxed">
                        {whatIf.deltaMonthlySavingsCents > 0 ? (
                          <>
                            Ahorrarías{' '}
                            <span className="font-extrabold">
                              +{formatDop(whatIf.deltaMonthlySavingsCents)} al mes
                            </span>{' '}
                            y tendrías{' '}
                            <span className="font-extrabold">
                              {formatDop(whatIf.deltaProjectedCents, { decimals: 'never' })} más
                            </span>{' '}
                            en {whatIf.months} meses.
                          </>
                        ) : (
                          'Mueve los controles para ver cuánto más podrías ahorrar.'
                        )}
                      </p>
                    </div>

                    <p className="mt-3 text-[11px] leading-relaxed text-muted">
                      Proyección simple: el recorte se suma a tu ahorro mensual y se multiplica por
                      los meses del horizonte, partiendo de los{' '}
                      {formatDop(currentSavingsCents, { decimals: 'never' })} que ya tienes en tus
                      metas. No incluye rendimientos ni inflación.
                    </p>
                  </div>
                ) : (
                  <div className="flex h-full items-center justify-center rounded-3xl border border-dashed border-line-strong p-6 text-center text-sm text-muted">
                    Escribe un ingreso mensual mayor que cero para simular tu ahorro.
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function incomeTouchHint(_touched: boolean, valid: boolean, text: string): ReactNode {
  if (!text.trim()) return <p className="hint">Usamos el ingreso base de tu mes en curso.</p>;
  if (!valid) return <p className="error-text">Escribe un monto válido mayor que cero.</p>;
  return null;
}

function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: typeof TrendingUp;
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-muted uppercase">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </p>
      <p
        className="mt-2 text-xl leading-tight font-extrabold tracking-tight tabular sm:text-2xl"
        style={{ color: accent ?? 'var(--ink)' }}
      >
        {value}
      </p>
      {sub ? <p className="mt-1 text-[11px] leading-snug text-muted">{sub}</p> : null}
    </div>
  );
}

function MiniMetric({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-2xl bg-surface-2 p-3">
      <p className="text-[10.5px] font-bold tracking-wide text-muted uppercase">{label}</p>
      <p
        className="mt-0.5 text-sm font-extrabold tabular"
        style={{ color: accent ?? 'var(--ink)' }}
      >
        {value}
      </p>
    </div>
  );
}

function CutSlider({
  id,
  bucket,
  label,
  hint,
  value,
  max,
  step,
  disabled,
  onChange,
}: {
  id: string;
  bucket: Bucket;
  label: string;
  hint: string;
  value: number;
  max: number;
  step: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const color = BUCKET_COLOR[bucket];
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-ink-soft">
          {label}
        </label>
        <span
          className="text-sm font-extrabold tabular"
          style={{ color: value > 0 ? BUCKET_COLOR[bucket] : 'var(--muted)' }}
        >
          −{formatDop(value, { decimals: 'never' })} / mes
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={Math.max(0, max)}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-surface-3 disabled:cursor-not-allowed disabled:opacity-50"
        style={{ accentColor: color }}
        aria-valuetext={`${formatDop(value, { decimals: 'never' })} de recorte mensual`}
      />
      <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted">
        <span>{hint}</span>
        <span className="shrink-0 tabular">Máx. {formatDop(max, { decimals: 'never' })}</span>
      </div>
    </div>
  );
}

function ScenarioBox({
  title,
  monthlyCents,
  ratePct,
  projectedCents,
  horizon,
  highlight = false,
}: {
  title: string;
  monthlyCents: number;
  ratePct: number;
  projectedCents: number;
  horizon: number;
  highlight?: boolean;
}) {
  return (
    <div
      className={cn(
        'rounded-2xl border p-3.5',
        highlight ? 'border-savings/40 bg-surface shadow-card' : 'border-line bg-surface/60',
      )}
    >
      <p className="text-[10.5px] font-bold tracking-wide text-muted uppercase">{title}</p>
      <p className="mt-1.5 text-[11px] text-muted">Ahorro mensual</p>
      <p className="text-lg leading-tight font-extrabold text-ink tabular sm:text-xl">
        {formatDop(monthlyCents, { decimals: 'never' })}
      </p>
      <dl className="mt-2.5 space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted">Tasa de ahorro</dt>
          <dd
            className={cn(
              'font-extrabold tabular',
              ratePct >= 20 ? 'text-savings-ink' : 'text-warning-ink',
            )}
          >
            {ratePct} %
          </dd>
        </div>
        <div className="flex items-center justify-between gap-2">
          <dt className="text-muted">En {horizon} meses</dt>
          <dd className="font-extrabold text-ink tabular">
            {formatDop(projectedCents, { decimals: 'never' })}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function ReportsSkeleton() {
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-28 rounded-3xl" />
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        <Skeleton className="h-72 rounded-3xl" />
        <Skeleton className="h-72 rounded-3xl" />
      </div>
      <Skeleton className="h-96 rounded-3xl" />
    </div>
  );
}
