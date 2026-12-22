import {
  BUCKET_META,
  centsToInputValue,
  formatDop,
  parseAmountToCents,
  type CategoryDTO,
  type FixedExpenseDTO,
} from '@ahorritosrd/shared';
import { Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { errorMessage } from '../lib/api';
import { CategoryIcon } from '../lib/icons';
import {
  useCategories,
  useCreateFixedExpense,
  useDeleteFixedExpense,
  useUpdateFixedExpense,
} from '../lib/queries';
import { BUCKET_ICON_BG } from '../lib/status';
import { useToast } from './Toast';
import { Button, Callout, ConfirmDialog, Modal, MoneyInput, cn } from './ui';

export interface FixedExpenseSheetProps {
  open: boolean;
  onClose: () => void;
  fixed?: FixedExpenseDTO | null;
  /** Categoría sugerida al crear (p. ej. desde una fila de Necesidades). */
  defaultCategoryId?: string;
}

export function FixedExpenseSheet({
  open,
  onClose,
  fixed,
  defaultCategoryId,
}: FixedExpenseSheetProps) {
  const toast = useToast();
  const editing = Boolean(fixed);

  const [name, setName] = useState('');
  const [amountText, setAmountText] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [dueDay, setDueDay] = useState('1');
  const [active, setActive] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const categoriesQuery = useCategories(undefined, { enabled: open });
  const createMutation = useCreateFixedExpense();
  const updateMutation = useUpdateFixedExpense();
  const deleteMutation = useDeleteFixedExpense();

  const options = useMemo(() => {
    const groups: Record<'NEEDS' | 'WANTS', CategoryDTO[]> = { NEEDS: [], WANTS: [] };
    for (const category of categoriesQuery.data ?? []) {
      if (category.type !== 'EXPENSE') continue;
      if (category.bucket === 'NEEDS') groups.NEEDS.push(category);
      else if (category.bucket === 'WANTS') groups.WANTS.push(category);
    }
    return groups;
  }, [categoriesQuery.data]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    if (fixed) {
      setName(fixed.name);
      setAmountText(centsToInputValue(fixed.amountCents));
      setCategoryId(fixed.categoryId);
      setDueDay(String(fixed.dueDay));
      setActive(fixed.active);
    } else {
      setName('');
      setAmountText('');
      setCategoryId(defaultCategoryId ?? '');
      setDueDay('1');
      setActive(true);
    }
  }, [open, fixed, defaultCategoryId]);

  // Al crear, si no hay categoría elegida, preseleccionamos la primera de Necesidades.
  useEffect(() => {
    if (!open || fixed || categoryId) return;
    const first = options.NEEDS[0] ?? options.WANTS[0];
    if (first) setCategoryId(first.id);
  }, [open, fixed, categoryId, options]);

  const busy = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  async function handleSubmit() {
    setError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Escribe un nombre para el gasto fijo (mínimo 2 caracteres).');
      return;
    }
    const amountCents = parseAmountToCents(amountText);
    if (amountCents === null || amountCents <= 0) {
      setError('Escribe un monto válido mayor que cero.');
      return;
    }
    const due = Number(dueDay);
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      setError('El día de vencimiento debe estar entre 1 y 31.');
      return;
    }
    if (!categoryId) {
      setError('Elige una categoría de Necesidades o Deseos.');
      return;
    }
    try {
      if (fixed) {
        await updateMutation.mutateAsync({
          id: fixed.id,
          input: { name: trimmedName, amountCents, categoryId, dueDay: due, active },
        });
        toast('Gasto fijo actualizado.', { tone: 'success' });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          amountCents,
          categoryId,
          dueDay: due,
          active: true,
        });
        toast('Gasto fijo agregado. Se reservará en su sobre cada mes.', { tone: 'success' });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleDelete() {
    if (!fixed) return;
    try {
      await deleteMutation.mutateAsync(fixed.id);
      toast('Gasto fijo eliminado. Los pagos ya registrados se conservan.', { tone: 'success' });
      setConfirmDelete(false);
      onClose();
    } catch (err) {
      setConfirmDelete(false);
      setError(errorMessage(err));
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editing ? 'Editar gasto fijo' : 'Nuevo gasto fijo'}
        description="Los gastos fijos se reservan automáticamente dentro de su sobre hasta que los pagues."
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
            <Button onClick={() => void handleSubmit()} loading={busy && !deleteMutation.isPending}>
              {editing ? 'Guardar cambios' : 'Agregar gasto fijo'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="fixed-name">
              Nombre
            </label>
            <input
              id="fixed-name"
              type="text"
              className="field"
              value={name}
              maxLength={60}
              placeholder="Ej.: Alquiler"
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="fixed-amount">
                Monto mensual
              </label>
              <MoneyInput
                id="fixed-amount"
                value={amountText}
                onValueChange={setAmountText}
                placeholder="0"
              />
            </div>
            <div>
              <label className="label" htmlFor="fixed-due-day">
                Día de vencimiento
              </label>
              <input
                id="fixed-due-day"
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                className="field tabular"
                value={dueDay}
                onChange={(event) => setDueDay(event.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="label" htmlFor="fixed-category">
              Categoría
            </label>
            {categoriesQuery.isLoading ? (
              <div className="field text-muted">Cargando categorías…</div>
            ) : (
              <select
                id="fixed-category"
                className="field"
                value={categoryId}
                onChange={(event) => setCategoryId(event.target.value)}
              >
                <option value="" disabled>
                  Elige una categoría
                </option>
                {(['NEEDS', 'WANTS'] as const).map((bucket: 'NEEDS' | 'WANTS') =>
                  options[bucket].length > 0 ? (
                    <optgroup key={bucket} label={BUCKET_META[bucket].label}>
                      {options[bucket].map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </optgroup>
                  ) : null,
                )}
              </select>
            )}
            <p className="hint">
              Los gastos fijos solo pueden ser de Necesidades o Deseos. El ahorro va a tus metas.
            </p>
          </div>

          {editing ? (
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-line bg-surface-2 p-3.5">
              <span>
                <span className="block text-sm font-bold text-ink">Gasto fijo activo</span>
                <span className="block text-xs text-muted">
                  Si lo desactivas, dejamos de reservarlo cada mes sin borrar su historial.
                </span>
              </span>
              <input
                type="checkbox"
                className="peer sr-only"
                checked={active}
                onChange={(event) => setActive(event.target.checked)}
              />
              <span
                aria-hidden="true"
                className={cn(
                  'relative h-6 w-11 shrink-0 rounded-full transition',
                  active ? 'bg-savings' : 'bg-line-strong',
                )}
              >
                <span
                  className={cn(
                    'absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform',
                    active && 'translate-x-5',
                  )}
                />
              </span>
            </label>
          ) : null}

          {editing && fixed ? (
            <p className="text-xs text-muted">
              Monto actual:{' '}
              <span className="font-semibold text-ink-soft">{formatDop(fixed.amountCents)}</span>
              {' · '}
              {fixed.category.bucket ? (
                <span className="inline-flex items-center gap-1 align-middle">
                  <span
                    className={cn(
                      'flex size-5 items-center justify-center rounded-full',
                      BUCKET_ICON_BG[fixed.category.bucket],
                    )}
                  >
                    <CategoryIcon name={fixed.category.icon} className="size-3" />
                  </span>
                  {BUCKET_META[fixed.category.bucket].label}
                </span>
              ) : null}
            </p>
          ) : null}

          {error ? <Callout tone="danger">{error}</Callout> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="¿Eliminar este gasto fijo?"
        description="Dejará de reservarse en tu presupuesto. Los pagos ya registrados se conservan como gastos normales, sin vínculo al fijo."
        confirmLabel={deleteMutation.isPending ? 'Eliminando…' : 'Sí, eliminar'}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}
