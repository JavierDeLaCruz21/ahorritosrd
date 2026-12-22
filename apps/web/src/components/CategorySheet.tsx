import {
  BUCKETS,
  BUCKET_META,
  type Bucket,
  type CategoryDTO,
  type CategoryType,
} from '@ahorritosrd/shared';
import { useEffect, useState, type CSSProperties } from 'react';
import { errorMessage } from '../lib/api';
import { CATEGORY_ICON_CHOICES, CategoryIcon } from '../lib/icons';
import { useCreateCategory, useUpdateCategory } from '../lib/queries';
import { BUCKET_COLOR, BUCKET_TEXT, bucketDescription } from '../lib/status';
import { useToast } from './Toast';
import { Button, Callout, Modal, Segmented, cn } from './ui';

export interface CategorySheetProps {
  open: boolean;
  onClose: () => void;
  category?: CategoryDTO | null;
  defaultType?: CategoryType;
  defaultBucket?: Bucket;
}

export function CategorySheet({
  open,
  onClose,
  category,
  defaultType = 'EXPENSE',
  defaultBucket = 'WANTS',
}: CategorySheetProps) {
  const toast = useToast();
  const editing = Boolean(category);

  const [name, setName] = useState('');
  const [type, setType] = useState<CategoryType>(defaultType);
  const [bucket, setBucket] = useState<Bucket>(defaultBucket);
  const [icon, setIcon] = useState('circle');
  const [error, setError] = useState<string | null>(null);

  const createMutation = useCreateCategory();
  const updateMutation = useUpdateCategory();
  const busy = createMutation.isPending || updateMutation.isPending;

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (category) {
      setName(category.name);
      setType(category.type);
      setBucket(category.bucket ?? defaultBucket);
      setIcon(category.icon);
    } else {
      setName('');
      setType(defaultType);
      setBucket(defaultBucket);
      setIcon(defaultType === 'INCOME' ? 'hand-coins' : 'circle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- valores por defecto estables al abrir.
  }, [open, category]);

  async function handleSubmit() {
    setError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('El nombre debe tener al menos 2 caracteres.');
      return;
    }
    try {
      if (category) {
        await updateMutation.mutateAsync({
          id: category.id,
          input: {
            name: trimmedName,
            icon,
            ...(category.type === 'EXPENSE' ? { bucket } : {}),
          },
        });
        toast('Categoría actualizada.', { tone: 'success' });
      } else {
        await createMutation.mutateAsync({
          name: trimmedName,
          type,
          bucket: type === 'EXPENSE' ? bucket : null,
          icon,
        });
        toast('Categoría creada.', { tone: 'success' });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const effectiveType = category?.type ?? type;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Editar categoría' : 'Nueva categoría'}
      size="md"
      closeOnBackdrop={!busy}
      hideClose={busy}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </Button>
          <Button onClick={() => void handleSubmit()} loading={busy}>
            {editing ? 'Guardar cambios' : 'Crear categoría'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!editing ? (
          <Segmented
            ariaLabel="Tipo de categoría"
            className="w-full"
            value={type}
            onChange={(next) => {
              setType(next);
              setIcon(next === 'INCOME' ? 'hand-coins' : 'circle');
            }}
            options={[
              { value: 'EXPENSE', label: 'Gasto' },
              { value: 'INCOME', label: 'Ingreso' },
            ]}
          />
        ) : null}

        <div>
          <label className="label" htmlFor="cat-name">
            Nombre
          </label>
          <input
            id="cat-name"
            type="text"
            className="field"
            value={name}
            maxLength={40}
            placeholder={effectiveType === 'INCOME' ? 'Ej.: Bonos' : 'Ej.: Gimnasio'}
            onChange={(event) => setName(event.target.value)}
          />
          <p className="hint">
            No puede repetirse dentro del mismo tipo (sin distinguir mayúsculas).
          </p>
        </div>

        {effectiveType === 'EXPENSE' ? (
          <div>
            <span className="label">¿A qué sobre pertenece?</span>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Sobre">
              {BUCKETS.map((item) => {
                const selected = item === bucket;
                return (
                  <button
                    key={item}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setBucket(item)}
                    className={cn(
                      'rounded-2xl border p-3 text-left transition active:scale-[0.98]',
                      selected
                        ? 'border-transparent bg-surface-2 shadow-[inset_0_0_0_2px_var(--ring)]'
                        : 'border-line bg-surface hover:border-line-strong',
                    )}
                    style={
                      selected ? ({ '--ring': BUCKET_COLOR[item] } as CSSProperties) : undefined
                    }
                  >
                    <span className="flex items-center gap-1.5">
                      <span
                        className="size-2.5 rounded-full"
                        style={{ backgroundColor: BUCKET_COLOR[item] }}
                        aria-hidden="true"
                      />
                      <span className={cn('text-sm font-bold', BUCKET_TEXT[item])}>
                        {BUCKET_META[item].shortLabel}
                      </span>
                    </span>
                    <span className="mt-1 block text-[11px] leading-snug text-muted">
                      {bucketDescription(item)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div>
          <span className="label">Icono</span>
          <div
            className="grid grid-cols-7 gap-1.5 sm:grid-cols-10"
            role="radiogroup"
            aria-label="Icono de la categoría"
          >
            {CATEGORY_ICON_CHOICES.map((item) => {
              const selected = item === icon;
              return (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={`Icono ${item}`}
                  onClick={() => setIcon(item)}
                  className={cn(
                    'flex aspect-square items-center justify-center rounded-xl border transition active:scale-95',
                    selected
                      ? 'border-needs bg-needs-soft text-needs-ink shadow-card'
                      : 'border-line bg-surface text-muted hover:border-line-strong hover:text-ink',
                  )}
                >
                  <CategoryIcon name={item} className="size-[18px]" />
                </button>
              );
            })}
          </div>
        </div>

        {error ? <Callout tone="danger">{error}</Callout> : null}
      </div>
    </Modal>
  );
}
