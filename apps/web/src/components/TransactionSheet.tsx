import {
  BUCKETS,
  BUCKET_META,
  centsToInputValue,
  isValidISODate,
  parseAmountToCents,
  type Bucket,
  type CategoryDTO,
  type ISODate,
  type TransactionDTO,
} from '@ahorritosrd/shared';
import { Check, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { errorMessage } from '../lib/api';
import { todayISO } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import {
  useCategories,
  useCreateTransaction,
  useDeleteTransaction,
  useUpdateTransaction,
} from '../lib/queries';
import { BUCKET_CHIP, BUCKET_COLOR, BUCKET_ICON_BG } from '../lib/status';
import { useToast } from './Toast';
import { Button, Callout, ConfirmDialog, Modal, MoneyInput, Segmented, Spinner, cn } from './ui';

export interface TransactionInitial {
  type?: 'INCOME' | 'EXPENSE';
  amountCents?: number;
  date?: ISODate;
  categoryId?: string;
  fixedExpenseId?: string;
  /** Título y texto del botón cuando se usa para pagar un gasto fijo. */
  fixedName?: string;
}

export interface TransactionSheetProps {
  open: boolean;
  onClose: () => void;
  /** Si existe, edita ese movimiento en lugar de crear uno. */
  transaction?: TransactionDTO | null;
  initial?: TransactionInitial;
}

function findCategory(categories: CategoryDTO[], id: string): CategoryDTO | undefined {
  return categories.find((category) => category.id === id);
}

export function TransactionSheet({ open, onClose, transaction, initial }: TransactionSheetProps) {
  const toast = useToast();
  const editing = Boolean(transaction);
  const isFixedPayment = !editing && Boolean(initial?.fixedExpenseId);

  const [type, setType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState<ISODate>(todayISO());
  const [categoryId, setCategoryId] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // La hoja se monta siempre y se rellena al abrirse. `initialRef` evita que un objeto
  // literal nuevo en cada render del padre reinicie el formulario mientras se escribe.
  const initialRef = useRef(initial);
  initialRef.current = initial;

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setConfirmDelete(false);
    if (transaction) {
      setType(transaction.type);
      setAmountText(centsToInputValue(transaction.amountCents));
      setDate(transaction.date);
      setCategoryId(transaction.categoryId);
      setNote(transaction.note ?? '');
      return;
    }
    const start = initialRef.current ?? {};
    setType(start.type ?? 'EXPENSE');
    setAmountText(start.amountCents ? centsToInputValue(start.amountCents) : '');
    setDate(start.date ?? todayISO());
    setCategoryId(start.categoryId ?? '');
    setNote('');
  }, [open, transaction]);

  const categoriesQuery = useCategories(undefined, { enabled: open });
  const createMutation = useCreateTransaction();
  const updateMutation = useUpdateTransaction();
  const deleteMutation = useDeleteTransaction();

  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const fixedCategory =
    isFixedPayment && categoryId ? findCategory(categories, categoryId) : undefined;

  const expenseByBucket = useMemo(() => {
    const groups: Record<Bucket, CategoryDTO[]> = { NEEDS: [], WANTS: [], SAVINGS: [] };
    for (const category of categories) {
      if (category.type !== 'EXPENSE') continue;
      const bucket = category.bucket ?? 'NEEDS';
      groups[bucket].push(category);
    }
    return groups;
  }, [categories]);

  const incomeCategories = useMemo(
    () => categories.filter((category) => category.type === 'INCOME'),
    [categories],
  );

  const busy = createMutation.isPending || updateMutation.isPending;

  async function handleSubmit() {
    setFormError(null);
    const amountCents = parseAmountToCents(amountText);
    if (amountCents === null || amountCents <= 0) {
      setFormError('Escribe un monto válido mayor que cero (ej.: 1,250.50).');
      return;
    }
    if (!categoryId) {
      setFormError('Elige una categoría para el movimiento.');
      return;
    }
    if (!isValidISODate(date)) {
      setFormError('Elige una fecha válida.');
      return;
    }
    const trimmedNote = note.trim();

    try {
      if (transaction) {
        await updateMutation.mutateAsync({
          id: transaction.id,
          input: {
            amountCents,
            date,
            categoryId,
            note: trimmedNote ? trimmedNote : null,
          },
        });
        toast('Movimiento actualizado.', { tone: 'success' });
      } else {
        await createMutation.mutateAsync({
          type,
          amountCents,
          date,
          categoryId,
          ...(trimmedNote ? { note: trimmedNote } : {}),
          ...(isFixedPayment && initial?.fixedExpenseId
            ? { fixedExpenseId: initial.fixedExpenseId }
            : {}),
        });
        if (isFixedPayment) {
          toast(`Pago de ${initial?.fixedName ?? 'gasto fijo'} registrado.`, { tone: 'success' });
        } else {
          toast(type === 'INCOME' ? 'Ingreso registrado.' : 'Gasto registrado.', {
            tone: 'success',
          });
        }
      }
      onClose();
    } catch (error) {
      setFormError(errorMessage(error));
    }
  }

  async function handleDelete() {
    if (!transaction) return;
    try {
      await deleteMutation.mutateAsync(transaction.id);
      toast('Movimiento eliminado.', { tone: 'success' });
      setConfirmDelete(false);
      onClose();
    } catch (error) {
      setConfirmDelete(false);
      setFormError(errorMessage(error));
    }
  }

  const title = editing
    ? 'Editar movimiento'
    : isFixedPayment
      ? `Pagar ${initial?.fixedName ?? 'gasto fijo'}`
      : 'Nuevo movimiento';

  const description = editing
    ? transaction?.fixedExpenseId
      ? 'Este movimiento paga un gasto fijo. Si cambias la fecha a otro mes, se moverá el pago.'
      : undefined
    : isFixedPayment
      ? 'Se registrará como gasto en el mes de la fecha.'
      : undefined;

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={title}
        description={description}
        size="md"
        closeOnBackdrop={!busy}
        hideClose={busy}
        footer={
          <>
            {editing ? (
              <Button
                variant="danger-soft"
                icon={Trash2}
                className="sm:mr-auto"
                onClick={() => setConfirmDelete(true)}
                disabled={busy}
              >
                Eliminar
              </Button>
            ) : null}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void handleSubmit()} loading={busy}>
              {editing ? 'Guardar cambios' : isFixedPayment ? 'Registrar pago' : 'Guardar'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {!editing && !isFixedPayment ? (
            <Segmented
              ariaLabel="Tipo de movimiento"
              className="w-full"
              value={type}
              onChange={(next) => {
                setType(next);
                setFormError(null);
                // Las categorías de gasto e ingreso son distintas: limpiamos la selección.
                const selected = findCategory(categories, categoryId);
                if (!selected || selected.type !== next) setCategoryId('');
              }}
              options={[
                { value: 'EXPENSE', label: 'Gasto' },
                { value: 'INCOME', label: 'Ingreso' },
              ]}
            />
          ) : null}

          <div>
            <label className="label" htmlFor="tx-amount">
              Monto
            </label>
            <MoneyInput
              id="tx-amount"
              size="hero"
              value={amountText}
              onValueChange={(value) => {
                setAmountText(value);
                if (formError) setFormError(null);
              }}
              placeholder="0"
              aria-invalid={Boolean(formError) || undefined}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="tx-date">
                Fecha
              </label>
              <input
                id="tx-date"
                type="date"
                className="field tabular"
                value={date}
                max="2100-12-31"
                min="2000-01-01"
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="tx-note">
                Nota <span className="font-normal text-muted">(opcional)</span>
              </label>
              <input
                id="tx-note"
                type="text"
                className="field"
                value={note}
                maxLength={200}
                placeholder={
                  type === 'INCOME' ? 'Ej.: Nómina quincenal' : 'Ej.: Supermercado Nacional'
                }
                onChange={(event) => setNote(event.target.value)}
              />
            </div>
          </div>

          {isFixedPayment && fixedCategory ? (
            <div>
              <span className="label">Categoría del gasto fijo</span>
              <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2 p-3">
                <span
                  className={cn(
                    'flex size-10 items-center justify-center rounded-full',
                    BUCKET_ICON_BG[fixedCategory.bucket ?? 'NEEDS'],
                  )}
                >
                  <CategoryIcon name={fixedCategory.icon} className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">{fixedCategory.name}</p>
                  <p className="text-xs text-muted">
                    {fixedCategory.bucket ? BUCKET_META[fixedCategory.bucket].label : 'Gasto'}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div>
              <span className="label">Categoría</span>
              {categoriesQuery.isLoading ? (
                <div className="flex items-center justify-center gap-2 rounded-2xl border border-line bg-surface-2 py-8 text-sm text-muted">
                  <Spinner className="size-4" /> Cargando categorías…
                </div>
              ) : categoriesQuery.isError ? (
                <Callout tone="danger">
                  No pudimos cargar tus categorías.{' '}
                  <button
                    type="button"
                    className="font-bold underline"
                    onClick={() => void categoriesQuery.refetch()}
                  >
                    Reintentar
                  </button>
                </Callout>
              ) : type === 'INCOME' ? (
                <CategoryGrid
                  categories={incomeCategories}
                  selectedId={categoryId}
                  onSelect={(id) => {
                    setCategoryId(id);
                    if (formError) setFormError(null);
                  }}
                  tone="income"
                />
              ) : (
                <div className="space-y-3">
                  {BUCKETS.map((bucket) => {
                    const items = expenseByBucket[bucket];
                    if (items.length === 0) return null;
                    return (
                      <div key={bucket}>
                        <div className="mb-1.5 flex items-center gap-1.5">
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-bold tracking-wide text-muted uppercase">
                            {BUCKET_META[bucket].label}
                          </span>
                        </div>
                        <CategoryGrid
                          categories={items}
                          selectedId={categoryId}
                          onSelect={(id) => {
                            setCategoryId(id);
                            if (formError) setFormError(null);
                          }}
                          tone={bucket}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {formError ? <Callout tone="danger">{formError}</Callout> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="¿Eliminar este movimiento?"
        description="Esta acción no se puede deshacer. Los sobres y reportes se recalcularán sin este movimiento."
        confirmLabel={deleteMutation.isPending ? 'Eliminando…' : 'Sí, eliminar'}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}

function CategoryGrid({
  categories,
  selectedId,
  onSelect,
  tone,
}: {
  categories: CategoryDTO[];
  selectedId: string;
  onSelect: (id: string) => void;
  tone: Bucket | 'income';
}) {
  if (categories.length === 0) {
    return (
      <p className="rounded-2xl border border-dashed border-line-strong px-4 py-5 text-center text-sm text-muted">
        No hay categorías disponibles. Créalas en Ajustes → Categorías.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Categoría">
      {categories.map((category) => {
        const selected = category.id === selectedId;
        const iconBg = tone === 'income' ? 'bg-savings-soft text-savings' : BUCKET_ICON_BG[tone];
        const selectedRing =
          tone === 'income'
            ? 'border-savings bg-savings-soft/60'
            : tone === 'NEEDS'
              ? 'border-needs bg-needs-soft/60'
              : tone === 'WANTS'
                ? 'border-wants bg-wants-soft/60'
                : 'border-savings bg-savings-soft/60';
        return (
          <button
            key={category.id}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onSelect(category.id)}
            className={cn(
              'relative flex min-h-[52px] items-center gap-2 rounded-2xl border bg-surface px-2.5 py-2 text-left text-[13px] leading-tight font-semibold text-ink transition active:scale-[0.98]',
              selected
                ? cn(selectedRing, 'shadow-card')
                : 'border-line hover:border-line-strong hover:bg-surface-2',
            )}
          >
            <span
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full',
                iconBg,
              )}
            >
              <CategoryIcon name={category.icon} className="size-4" />
            </span>
            <span className="min-w-0 flex-1 break-words">{category.name}</span>
            {selected ? (
              <span className="absolute -top-1.5 -right-1.5 flex size-[18px] items-center justify-center rounded-full bg-ink text-canvas">
                <Check className="size-3" strokeWidth={3} aria-hidden="true" />
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/** Etiqueta de categoría para usar en encabezados (no exportada fuera del módulo). */
export function bucketChipClass(bucket: Bucket | null): string {
  return bucket ? BUCKET_CHIP[bucket] : 'bg-surface-2 text-ink-soft';
}
