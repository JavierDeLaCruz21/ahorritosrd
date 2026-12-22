import {
  BUCKETS,
  BUCKET_META,
  formatDop,
  type Bucket,
  type TransactionDTO,
} from '@ahorritosrd/shared';
import { Plus, ReceiptText, Repeat, Search, SlidersHorizontal, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useQuickAdd } from '../components/AppLayout';
import { TransactionSheet } from '../components/TransactionSheet';
import {
  Button,
  EmptyState,
  ErrorState,
  ListSkeleton,
  MonthNav,
  Segmented,
  Spinner,
  cn,
} from '../components/ui';
import { capitalize, currentMonthKey, dayGroupLabel, monthTitle, todayISO } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { useInfiniteTransactions, type TransactionFilters } from '../lib/queries';
import { BUCKET_COLOR, BUCKET_ICON_BG } from '../lib/status';

type TypeFilter = 'ALL' | 'EXPENSE' | 'INCOME';
type BucketFilter = 'ALL' | Bucket;

export function TransactionsPage() {
  const quickAdd = useQuickAdd();
  const currentMonth = currentMonthKey();
  const today = todayISO();

  const [month, setMonth] = useState(currentMonth);
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [editing, setEditing] = useState<TransactionDTO | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const filters = useMemo<TransactionFilters>(
    () => ({
      month,
      ...(typeFilter !== 'ALL' ? { type: typeFilter } : {}),
      ...(typeFilter !== 'INCOME' && bucketFilter !== 'ALL' ? { bucket: bucketFilter } : {}),
      ...(debouncedSearch ? { q: debouncedSearch } : {}),
      limit: 30,
    }),
    [month, typeFilter, bucketFilter, debouncedSearch],
  );

  const query = useInfiniteTransactions(filters);

  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const total = query.data?.pages[0]?.total ?? 0;

  const groups = useMemo(() => {
    const result: { date: string; items: TransactionDTO[] }[] = [];
    for (const tx of items) {
      const last = result[result.length - 1];
      if (last && last.date === tx.date) last.items.push(tx);
      else result.push({ date: tx.date, items: [tx] });
    }
    return result;
  }, [items]);

  const hasActiveFilters = typeFilter !== 'ALL' || bucketFilter !== 'ALL' || search.trim() !== '';

  function resetFilters() {
    setTypeFilter('ALL');
    setBucketFilter('ALL');
    setSearch('');
    setDebouncedSearch('');
  }

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">
            Movimientos
          </h1>
          <p className="mt-1 text-sm text-muted">Todos tus gastos e ingresos, agrupados por día.</p>
        </div>
        <Button
          icon={Plus}
          className="hidden sm:inline-flex"
          onClick={() =>
            quickAdd.openCreate({ type: typeFilter === 'INCOME' ? 'INCOME' : 'EXPENSE' })
          }
        >
          Nuevo movimiento
        </Button>
      </header>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <MonthNav
          month={month}
          onChange={setMonth}
          canGoNext={month < currentMonth}
          currentMonth={currentMonth}
        />
        {typeFilter !== 'INCOME' ? (
          <div className="no-scrollbar -mx-1 flex max-w-full items-center gap-1.5 overflow-x-auto px-1">
            <BucketChip
              active={bucketFilter === 'ALL'}
              label="Todos"
              onClick={() => setBucketFilter('ALL')}
            />
            {BUCKETS.map((bucket) => (
              <BucketChip
                key={bucket}
                active={bucketFilter === bucket}
                label={BUCKET_META[bucket].shortLabel}
                color={BUCKET_COLOR[bucket]}
                onClick={() => setBucketFilter(bucket)}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div className="card mb-4 flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:p-4">
        <Segmented
          ariaLabel="Tipo de movimiento"
          value={typeFilter}
          onChange={(next) => {
            setTypeFilter(next);
            if (next === 'INCOME') setBucketFilter('ALL');
          }}
          options={[
            { value: 'ALL', label: 'Todos' },
            { value: 'EXPENSE', label: 'Gastos' },
            { value: 'INCOME', label: 'Ingresos' },
          ]}
        />
        <div className="relative sm:ml-auto sm:w-64">
          <Search
            className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por nota o categoría…"
            aria-label="Buscar movimientos"
            className="field py-2 pr-9 pl-9"
          />
          {search ? (
            <button
              type="button"
              aria-label="Limpiar búsqueda"
              onClick={() => setSearch('')}
              className="absolute top-1/2 right-2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:bg-surface-2 hover:text-ink"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      <div className="mb-3 flex items-center justify-between gap-2 px-1 text-xs font-semibold text-muted">
        <span>
          {query.isSuccess
            ? `${total} ${total === 1 ? 'movimiento' : 'movimientos'} en ${monthTitle(month).toLowerCase()}`
            : monthTitle(month)}
        </span>
        {hasActiveFilters ? (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 rounded-full px-2 py-1 font-bold text-needs-ink transition hover:bg-needs-soft"
          >
            <X className="size-3.5" aria-hidden="true" /> Limpiar filtros
          </button>
        ) : null}
      </div>

      {query.isLoading ? (
        <ListSkeleton rows={7} />
      ) : query.isError ? (
        <ErrorState
          message="No pudimos cargar tus movimientos."
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={hasActiveFilters ? SlidersHorizontal : ReceiptText}
            title={
              hasActiveFilters
                ? 'Nada coincide con estos filtros'
                : `Sin movimientos en ${monthTitle(month).toLowerCase()}`
            }
            description={
              hasActiveFilters
                ? 'Prueba con otro sobre, otro tipo de movimiento o borra la búsqueda.'
                : 'Registra un gasto o un ingreso y aparecerá aquí al instante.'
            }
            action={
              hasActiveFilters ? (
                <Button variant="secondary" icon={X} onClick={resetFilters}>
                  Limpiar filtros
                </Button>
              ) : (
                <Button icon={Plus} onClick={() => quickAdd.openCreate()}>
                  Registrar movimiento
                </Button>
              )
            }
          />
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((group) => {
            const net = group.items.reduce(
              (sum, tx) => sum + (tx.type === 'INCOME' ? tx.amountCents : -tx.amountCents),
              0,
            );
            return (
              <section key={group.date} aria-label={group.date}>
                <div className="mb-1.5 flex items-center justify-between gap-2 px-2">
                  <h2 className="text-xs font-bold tracking-wide text-muted uppercase">
                    {dayGroupLabel(group.date, today)}
                  </h2>
                  {net !== 0 ? (
                    <span
                      className={cn(
                        'text-xs font-bold tabular',
                        net > 0 ? 'text-savings-ink' : 'text-muted',
                      )}
                    >
                      {net > 0 ? '+' : '−'}
                      {formatDop(Math.abs(net))}
                    </span>
                  ) : null}
                </div>
                <ul className="card divide-y divide-line/70 overflow-hidden">
                  {group.items.map((tx) => (
                    <li key={tx.id}>
                      <TransactionRow tx={tx} onClick={() => setEditing(tx)} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}

          <div className="flex flex-col items-center gap-2 pt-1">
            {query.hasNextPage ? (
              <Button
                variant="secondary"
                onClick={() => void query.fetchNextPage()}
                loading={query.isFetchingNextPage}
              >
                {query.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
              </Button>
            ) : (
              <p className="text-xs text-muted">
                Mostraste los {items.length} movimientos de este mes.
              </p>
            )}
            {query.isFetching && !query.isFetchingNextPage ? (
              <span className="inline-flex items-center gap-1.5 text-xs text-muted">
                <Spinner className="size-3.5" /> Actualizando…
              </span>
            ) : null}
          </div>
        </div>
      )}

      <TransactionSheet
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        transaction={editing}
      />
    </div>
  );
}

function BucketChip({
  active,
  label,
  color,
  onClick,
}: {
  active: boolean;
  label: string;
  color?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition',
        active
          ? 'border-ink bg-ink text-canvas'
          : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:bg-surface-2',
      )}
    >
      {color ? (
        <span
          className="size-2 rounded-full"
          style={{ backgroundColor: active ? 'currentColor' : color }}
          aria-hidden="true"
        />
      ) : null}
      {label}
    </button>
  );
}

function TransactionRow({ tx, onClick }: { tx: TransactionDTO; onClick: () => void }) {
  const isIncome = tx.type === 'INCOME';
  const bucket = tx.bucket;
  const title = isIncome ? tx.note || tx.category.name : tx.category.name;
  const subParts: string[] = [];
  if (isIncome) {
    if (tx.note) subParts.push(tx.category.name);
  } else {
    if (tx.note) subParts.push(tx.note);
    if (tx.fixedExpenseId) subParts.push('Pago de gasto fijo');
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-surface-2/70 active:bg-surface-2"
    >
      <span
        className={cn(
          'flex size-10 shrink-0 items-center justify-center rounded-full',
          isIncome || !bucket ? 'bg-savings-soft text-savings' : BUCKET_ICON_BG[bucket],
        )}
      >
        <CategoryIcon name={tx.category.icon} className="size-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold text-ink">{title}</p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted">
          {tx.fixedExpenseId ? <Repeat className="size-3 shrink-0" aria-hidden="true" /> : null}
          <span className="truncate">
            {subParts.length > 0
              ? subParts.join(' · ')
              : isIncome
                ? 'Ingreso'
                : capitalize(tx.category.name)}
          </span>
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p
          className={cn(
            'text-sm font-extrabold tabular',
            isIncome ? 'text-savings-ink' : 'text-ink',
          )}
        >
          {isIncome ? '+' : '−'}
          {formatDop(tx.amountCents)}
        </p>
        {!isIncome && bucket ? (
          <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] text-muted">
            <span
              className="size-1.5 rounded-full"
              style={{ backgroundColor: BUCKET_COLOR[bucket] }}
              aria-hidden="true"
            />
            {BUCKET_META[bucket].shortLabel}
          </p>
        ) : (
          <p className="mt-0.5 text-[11px] text-muted">Ingreso</p>
        )}
      </div>
    </button>
  );
}
