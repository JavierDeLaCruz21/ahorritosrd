import {
  centsToInputValue,
  formatDop,
  isValidISODate,
  parseAmountToCents,
  type GoalDTO,
} from '@ahorritosrd/shared';
import { useEffect, useState } from 'react';
import { errorMessage } from '../lib/api';
import { todayISO } from '../lib/format';
import { useContribute } from '../lib/queries';
import { useToast } from './Toast';
import { Button, Callout, Modal, MoneyInput, cn } from './ui';

export interface ContributionSheetProps {
  open: boolean;
  onClose: () => void;
  goal: GoalDTO | null;
}

export function ContributionSheet({ open, onClose, goal }: ContributionSheetProps) {
  const toast = useToast();
  const contribute = useContribute();
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayISO());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAmountText('');
    setDate(todayISO());
    setNote('');
    setError(null);
  }, [open, goal?.id]);

  if (!goal) return null;

  const quickAmounts: { label: string; cents: number }[] = [];
  if (goal.suggestedMonthlyCents && goal.suggestedMonthlyCents > 0) {
    quickAmounts.push({
      label: `Sugerido: ${formatDop(goal.suggestedMonthlyCents, { decimals: 'never' })}`,
      cents: goal.suggestedMonthlyCents,
    });
  }
  if (goal.remainingCents > 0) {
    quickAmounts.push({
      label: `Restante: ${formatDop(goal.remainingCents, { decimals: 'never' })}`,
      cents: goal.remainingCents,
    });
  }

  async function handleSubmit() {
    if (!goal) return;
    setError(null);
    const amountCents = parseAmountToCents(amountText);
    if (amountCents === null || amountCents <= 0) {
      setError('Escribe un monto válido mayor que cero.');
      return;
    }
    if (!isValidISODate(date)) {
      setError('Elige una fecha válida.');
      return;
    }
    const trimmed = note.trim();
    try {
      const updated = await contribute.mutateAsync({
        goalId: goal.id,
        input: { amountCents, date, ...(trimmed ? { note: trimmed } : {}) },
      });
      if (updated.status === 'COMPLETED' && goal.status !== 'COMPLETED') {
        toast(`¡Completaste tu meta «${goal.name}»!`, { tone: 'success' });
      } else {
        toast(`Aporte de ${formatDop(amountCents)} a «${goal.name}».`, { tone: 'success' });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Aportar a la meta"
      description={`${goal.name} · llevas ${formatDop(goal.savedCents)} de ${formatDop(goal.targetCents)}`}
      size="sm"
      closeOnBackdrop={!contribute.isPending}
      hideClose={contribute.isPending}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={contribute.isPending}>
            Cancelar
          </Button>
          <Button onClick={() => void handleSubmit()} loading={contribute.isPending}>
            Registrar aporte
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="label" htmlFor="contrib-amount">
            Monto del aporte
          </label>
          <MoneyInput
            id="contrib-amount"
            size="lg"
            value={amountText}
            onValueChange={(value) => {
              setAmountText(value);
              if (error) setError(null);
            }}
            placeholder="0"
            invalid={Boolean(error)}
          />
          {quickAmounts.length > 0 ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {quickAmounts.map((quick) => (
                <button
                  key={quick.label}
                  type="button"
                  onClick={() => {
                    setAmountText(centsToInputValue(quick.cents));
                    setError(null);
                  }}
                  className={cn(
                    'rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink-soft transition hover:border-savings hover:bg-savings-soft hover:text-savings-ink',
                    parseAmountToCents(amountText) === quick.cents &&
                      'border-savings bg-savings-soft text-savings-ink',
                  )}
                >
                  {quick.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="contrib-date">
              Fecha
            </label>
            <input
              id="contrib-date"
              type="date"
              className="field tabular"
              value={date}
              max="2100-12-31"
              min="2000-01-01"
              onChange={(event) => setDate(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="contrib-note">
              Nota <span className="font-normal text-muted">(opcional)</span>
            </label>
            <input
              id="contrib-note"
              type="text"
              className="field"
              value={note}
              maxLength={160}
              placeholder="Ej.: Quincena 2"
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
        </div>

        <p className="hint">
          Los aportes cuentan como uso de tu sobre de Ahorro en el mes de la fecha.
        </p>

        {error ? <Callout tone="danger">{error}</Callout> : null}
      </div>
    </Modal>
  );
}
