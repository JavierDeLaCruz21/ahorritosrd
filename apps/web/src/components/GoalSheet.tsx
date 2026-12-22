import {
  centsToInputValue,
  formatDop,
  isValidISODate,
  parseAmountToCents,
  type GoalDTO,
} from '@ahorritosrd/shared';
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { errorMessage } from '../lib/api';
import { CategoryIcon, GOAL_ICON_CHOICES } from '../lib/icons';
import { useCreateGoal, useDeleteGoal, useUpdateGoal } from '../lib/queries';
import { useToast } from './Toast';
import { Button, Callout, ConfirmDialog, Modal, MoneyInput, cn } from './ui';

export interface GoalSheetProps {
  open: boolean;
  onClose: () => void;
  /** Si existe, edita esa meta en lugar de crear una. */
  goal?: GoalDTO | null;
  /** Valores iniciales al crear (p. ej. fondo de emergencia sugerido). */
  initial?: { name?: string; targetCents?: number };
}

export function GoalSheet({ open, onClose, goal, initial }: GoalSheetProps) {
  const toast = useToast();
  const editing = Boolean(goal);

  const [name, setName] = useState('');
  const [targetText, setTargetText] = useState('');
  const [deadline, setDeadline] = useState('');
  const [icon, setIcon] = useState('piggy-bank');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const createMutation = useCreateGoal();
  const updateMutation = useUpdateGoal();
  const deleteMutation = useDeleteGoal();

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    if (goal) {
      setName(goal.name);
      setTargetText(centsToInputValue(goal.targetCents));
      setDeadline(goal.deadline ?? '');
      setIcon(goal.icon);
    } else {
      setName(initial?.name ?? '');
      setTargetText(initial?.targetCents ? centsToInputValue(initial.targetCents) : '');
      setDeadline('');
      setIcon('piggy-bank');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `initial` es un literal del padre.
  }, [open, goal]);

  const busy = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  async function handleSubmit() {
    setError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Ponle un nombre a tu meta (mínimo 2 caracteres).');
      return;
    }
    const targetCents = parseAmountToCents(targetText);
    if (targetCents === null || targetCents <= 0) {
      setError('Escribe una meta válida mayor que cero.');
      return;
    }
    if (deadline && !isValidISODate(deadline)) {
      setError('La fecha límite no es válida.');
      return;
    }
    try {
      if (goal) {
        const updated = await updateMutation.mutateAsync({
          id: goal.id,
          input: { name: trimmedName, targetCents, deadline: deadline || null, icon },
        });
        toast(
          updated.status === 'COMPLETED' && goal.status !== 'COMPLETED'
            ? `¡Completaste tu meta «${updated.name}»!`
            : 'Meta actualizada.',
          { tone: 'success' },
        );
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          targetCents,
          deadline: deadline || null,
          icon,
        });
        toast('Meta creada. ¡A ahorrar!', { tone: 'success' });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleToggleArchive() {
    if (!goal) return;
    const archiving = goal.status !== 'ARCHIVED';
    try {
      await updateMutation.mutateAsync({
        id: goal.id,
        input: { status: archiving ? 'ARCHIVED' : 'ACTIVE' },
      });
      toast(archiving ? 'Meta archivada.' : 'Meta reactivada.', { tone: 'success' });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleDelete() {
    if (!goal) return;
    try {
      await deleteMutation.mutateAsync(goal.id);
      toast('Meta eliminada.', { tone: 'success' });
      setConfirmDelete(false);
      onClose();
    } catch (err) {
      setConfirmDelete(false);
      setError(errorMessage(err));
    }
  }

  const archived = goal?.status === 'ARCHIVED';
  const targetCents = parseAmountToCents(targetText);

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        title={editing ? 'Editar meta' : 'Nueva meta de ahorro'}
        description={
          editing && goal
            ? goal.status === 'COMPLETED'
              ? 'Meta completada. Puedes subir la meta para seguir ahorrando o archivarla.'
              : archived
                ? 'Esta meta está archivada.'
                : 'Ajusta el nombre, la meta o la fecha límite.'
            : 'Ponle nombre a lo que quieres lograr y cuánto necesitas.'
        }
        size="md"
        closeOnBackdrop={!busy}
        hideClose={busy}
        footer={
          <>
            {editing && goal ? (
              <>
                <Button
                  variant="danger-soft"
                  icon={Trash2}
                  size="sm"
                  className="sm:mr-auto"
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy}
                >
                  Eliminar
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={archived ? ArchiveRestore : Archive}
                  onClick={() => void handleToggleArchive()}
                  disabled={busy}
                  className="sm:mr-2"
                >
                  {archived ? 'Reactivar' : 'Archivar'}
                </Button>
              </>
            ) : null}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Cancelar
            </Button>
            <Button onClick={() => void handleSubmit()} loading={busy && !deleteMutation.isPending}>
              {editing ? 'Guardar cambios' : 'Crear meta'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label" htmlFor="goal-name">
              Nombre de la meta
            </label>
            <input
              id="goal-name"
              type="text"
              className="field"
              value={name}
              maxLength={60}
              placeholder="Ej.: Fondo de emergencia"
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="goal-target">
                Meta (monto total)
              </label>
              <MoneyInput
                id="goal-target"
                value={targetText}
                onValueChange={setTargetText}
                placeholder="0"
              />
              {goal && goal.savedCents > 0 && targetCents !== null && targetCents > 0 ? (
                <p className="hint">
                  Ya tienes {formatDop(goal.savedCents)} ahorrados (
                  {Math.round((goal.savedCents / targetCents) * 100)} %).
                </p>
              ) : null}
            </div>
            <div>
              <label className="label" htmlFor="goal-deadline">
                Fecha límite <span className="font-normal text-muted">(opcional)</span>
              </label>
              <input
                id="goal-deadline"
                type="date"
                className="field tabular"
                value={deadline}
                max="2100-12-31"
                min="2000-01-01"
                onChange={(event) => setDeadline(event.target.value)}
              />
              {deadline ? (
                <button
                  type="button"
                  className="hint font-semibold text-needs underline-offset-2 hover:underline"
                  onClick={() => setDeadline('')}
                >
                  Quitar fecha límite
                </button>
              ) : (
                <p className="hint">Con fecha límite te sugerimos cuánto aportar al mes.</p>
              )}
            </div>
          </div>

          <div>
            <span className="label">Icono</span>
            <div
              className="grid grid-cols-7 gap-1.5 sm:grid-cols-10"
              role="radiogroup"
              aria-label="Icono de la meta"
            >
              {GOAL_ICON_CHOICES.map((name) => {
                const selected = name === icon;
                return (
                  <button
                    key={name}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={`Icono ${name}`}
                    onClick={() => setIcon(name)}
                    className={cn(
                      'flex aspect-square items-center justify-center rounded-xl border transition active:scale-95',
                      selected
                        ? 'border-savings bg-savings-soft text-savings-ink shadow-card'
                        : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
                    )}
                  >
                    <CategoryIcon name={name} className="size-[18px]" />
                  </button>
                );
              })}
            </div>
          </div>

          {error ? <Callout tone="danger">{error}</Callout> : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmDelete}
        title="¿Eliminar esta meta?"
        description="Se eliminarán también todos sus aportes registrados. Los meses anteriores se recalcularán sin ellos. Esta acción no se puede deshacer."
        confirmLabel={deleteMutation.isPending ? 'Eliminando…' : 'Sí, eliminar'}
        loading={deleteMutation.isPending}
        onConfirm={() => void handleDelete()}
        onClose={() => setConfirmDelete(false)}
      />
    </>
  );
}
