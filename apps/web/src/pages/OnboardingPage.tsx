import {
  BUCKETS,
  BUCKET_META,
  DEFAULT_RULE,
  EMERGENCY_FUND_MONTHS,
  ONBOARDING_FIXED_SUGGESTIONS,
  SUGGESTED_EMERGENCY_GOAL_NAME,
  allocateIncome,
  areRulesEqual,
  centsToInputValue,
  feasibilityCheck,
  formatBpsPercent,
  formatDop,
  formatRuleLabel,
  parseAmountToCents,
  type CategoryDTO,
  type OnboardingCompleteInput,
  type Rule,
} from '@ahorritosrd/shared';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  LogOut,
  Plus,
  Sparkles,
  TriangleAlert,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { BrandLockup } from '../components/AppLayout';
import { BrandFooter } from '../components/BrandFooter';
import { ThemeToggle } from '../components/ThemeToggle';
import { useToast } from '../components/Toast';
import { Button, Callout, MoneyInput, ProgressBar, Segmented, Spinner, cn } from '../components/ui';
import { errorMessage } from '../lib/api';
import { todayISO } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { useCategories, useCompleteOnboarding, useLogout, useSession } from '../lib/queries';
import { BUCKET_COLOR, BUCKET_ICON_BG } from '../lib/status';

const STEPS = [
  { label: 'Ingreso', title: '¿Cuánto ganas al mes?' },
  { label: 'Fijos', title: 'Tus gastos fijos de necesidad' },
  { label: 'Diagnóstico', title: '¿Cabe tu regla 50/30/20?' },
  { label: 'Plan', title: 'Tu plan en tres sobres' },
  { label: 'Ahorro previo', title: '¿Ya tienes un ahorro previo?' },
] as const;

interface FixedDraft {
  key: string;
  categoryId: string;
  name: string;
  amountText: string;
  dueDay: string;
  /** true si la persona lo agregó desde cero (nombre y categoría editables). */
  custom: boolean;
}

let draftCounter = 0;
function nextDraftKey(): string {
  draftCounter += 1;
  return `draft-${draftCounter}`;
}

export function OnboardingPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const session = useSession();
  const logout = useLogout();
  const complete = useCompleteOnboarding();
  const categoriesQuery = useCategories(undefined, { enabled: Boolean(session.data) });

  const [step, setStep] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Paso 1: ingreso
  const [incomeText, setIncomeText] = useState('');
  const [incomeType, setIncomeType] = useState<'FIXED' | 'VARIABLE'>('FIXED');
  const [frequency, setFrequency] = useState<'MONTHLY' | 'SEMIMONTHLY'>('SEMIMONTHLY');
  const [firstPayDay, setFirstPayDay] = useState(15);

  // Paso 2: gastos fijos
  const [drafts, setDrafts] = useState<FixedDraft[]>([]);

  // Paso 3: diagnóstico
  const [diagnosisChoice, setDiagnosisChoice] = useState<'ADJUSTED' | 'STRICT'>('ADJUSTED');

  // Paso 5: ahorro previo y primera meta
  const [hasPriorSavings, setHasPriorSavings] = useState<boolean | null>(null);
  const [priorSavingsText, setPriorSavingsText] = useState('');
  const [withGoal, setWithGoal] = useState(true);
  const [goalName, setGoalName] = useState(SUGGESTED_EMERGENCY_GOAL_NAME);
  const [goalTargetText, setGoalTargetText] = useState('');
  const [goalDeadline, setGoalDeadline] = useState('');

  const profile = session.data?.profile;
  const alreadyCompleted = profile?.onboardingCompleted === true;

  useEffect(() => {
    if (alreadyCompleted) navigate('/', { replace: true });
  }, [alreadyCompleted, navigate]);

  const categories = useMemo(() => categoriesQuery.data ?? [], [categoriesQuery.data]);
  const needCategories = useMemo(
    () =>
      categories.filter((category) => category.type === 'EXPENSE' && category.bucket === 'NEEDS'),
    [categories],
  );
  const suggestedCategories = useMemo(() => {
    const byName = new Map(
      needCategories.map((category) => [category.name.toLowerCase(), category]),
    );
    return ONBOARDING_FIXED_SUGGESTIONS.map((suggestion) => ({
      suggestion,
      category: byName.get(suggestion.categoryName.toLowerCase()),
    })).filter(
      (
        item,
      ): item is {
        suggestion: (typeof ONBOARDING_FIXED_SUGGESTIONS)[number];
        category: CategoryDTO;
      } => Boolean(item.category),
    );
  }, [needCategories]);

  const incomeCents = parseAmountToCents(incomeText) ?? 0;

  const fixedNeedsCents = useMemo(() => {
    let total = 0;
    for (const draft of drafts) {
      const cents = parseAmountToCents(draft.amountText);
      if (cents) total += cents;
    }
    return total;
  }, [drafts]);

  const feasibility = useMemo(() => {
    if (incomeCents <= 0) return null;
    try {
      return feasibilityCheck({
        netMonthlyCents: incomeCents,
        fixedNeedsCents,
        rule: DEFAULT_RULE,
      });
    } catch {
      return null;
    }
  }, [incomeCents, fixedNeedsCents]);

  const effectiveRule: Rule = useMemo(() => {
    if (!feasibility || feasibility.feasible) return DEFAULT_RULE;
    if (diagnosisChoice === 'ADJUSTED' && feasibility.adjustedRule) return feasibility.adjustedRule;
    return DEFAULT_RULE;
  }, [feasibility, diagnosisChoice]);

  const allocation = useMemo(
    () => (incomeCents > 0 ? allocateIncome(incomeCents, effectiveRule) : null),
    [incomeCents, effectiveRule],
  );

  const suggestedGoalCents = useMemo(() => {
    if (fixedNeedsCents > 0) return fixedNeedsCents * EMERGENCY_FUND_MONTHS;
    if (allocation) return allocation.needsCents * EMERGENCY_FUND_MONTHS;
    return 0;
  }, [fixedNeedsCents, allocation]);

  // Al llegar al paso de la meta, proponemos el objetivo sugerido si está vacío.
  useEffect(() => {
    if (step === 4 && !goalTargetText && suggestedGoalCents > 0) {
      setGoalTargetText(centsToInputValue(suggestedGoalCents));
    }
  }, [step, goalTargetText, suggestedGoalCents]);

  // ── Navegación entre pasos ─────────────────────────────────────────────
  function goNext() {
    setError(null);
    if (step === 0) {
      if (incomeCents <= 0) {
        setError('Escribe tu ingreso neto mensual en pesos (mayor que cero).');
        return;
      }
      if (incomeCents > 999_999_999) {
        setError('Ese monto es demasiado alto. Revisa tu ingreso neto mensual.');
        return;
      }
      setStep(1);
      return;
    }
    if (step === 1) {
      const problem = validateFixedDrafts(drafts);
      if (problem) {
        setError(problem);
        return;
      }
      if (feasibility && !feasibility.feasible && feasibility.fixedNeedsExceedIncomeCents > 0) {
        // Dejamos que el paso de diagnóstico muestre la advertencia.
        setStep(2);
        return;
      }
      if (feasibility && !feasibility.feasible) setDiagnosisChoice('ADJUSTED');
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!feasibility) {
        setError('Completa tu ingreso y tus gastos fijos para continuar.');
        return;
      }
      if (!feasibility.feasible && feasibility.fixedNeedsExceedIncomeCents > 0) {
        setError('Tus gastos fijos superan tu ingreso. Ajusta los fijos para poder continuar.');
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      setStep(4);
      return;
    }
    void handleFinish();
  }

  function goBack() {
    setError(null);
    setStep((current) => Math.max(0, current - 1));
  }

  async function handleFinish() {
    setError(null);
    if (hasPriorSavings === null) {
      setError('Indica si ya tienes un ahorro previo para continuar.');
      return;
    }

    let goal: OnboardingCompleteInput['goal'] = null;
    if (hasPriorSavings) {
      const priorCents = parseAmountToCents(priorSavingsText);
      if (priorCents === null || priorCents <= 0) {
        setError(
          'Escribe el monto de tu ahorro previo (mayor que cero) o cambia la respuesta a «No tengo ahorro previo».',
        );
        return;
      }
      if (goalName.trim().length < 2) {
        setError(
          'Ponle un nombre a la meta donde guardarás tu ahorro previo (mínimo 2 caracteres).',
        );
        return;
      }
      const target = parseAmountToCents(goalTargetText);
      if (target === null || target <= 0) {
        setError('Escribe una meta válida mayor que cero o cambia a «No tengo ahorro previo».');
        return;
      }
      if (target < priorCents) {
        setError('La meta debe ser al menos igual a tu ahorro previo. Sube el monto de la meta.');
        return;
      }
      goal = {
        name: goalName.trim(),
        targetCents: target,
        deadline: goalDeadline || null,
        initialContributionCents: priorCents,
      };
    } else if (withGoal) {
      if (goalName.trim().length < 2) {
        setError('Ponle un nombre a tu meta (mínimo 2 caracteres).');
        return;
      }
      const target = parseAmountToCents(goalTargetText);
      if (target === null || target <= 0) {
        setError('Escribe una meta válida mayor que cero o desactiva la meta por ahora.');
        return;
      }
      goal = {
        name: goalName.trim(),
        targetCents: target,
        deadline: goalDeadline || null,
      };
    }

    const fixedExpenses = drafts.map((draft) => {
      const category = categories.find((item) => item.id === draft.categoryId);
      return {
        name: draft.custom ? draft.name.trim() : (category?.name ?? draft.name),
        amountCents: parseAmountToCents(draft.amountText) ?? 0,
        categoryId: draft.categoryId,
        dueDay: Number(draft.dueDay),
      };
    });

    const payload: OnboardingCompleteInput = {
      profile: {
        monthlyNetIncomeCents: incomeCents,
        incomeType,
        frequency,
        firstPayDay,
        rule: effectiveRule,
        ruleMode: areRulesEqual(effectiveRule, DEFAULT_RULE) ? 'STRICT' : 'ADJUSTED',
      },
      fixedExpenses,
      hasPriorSavings,
      goal,
    };

    try {
      await complete.mutateAsync(payload);
      toast('¡Todo listo! Este es tu tablero.', { tone: 'success' });
      navigate('/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleLogout() {
    try {
      await logout.mutateAsync();
    } finally {
      navigate('/login', { replace: true });
    }
  }

  function addSuggestion(category: CategoryDTO) {
    setDrafts((current) => [
      ...current,
      {
        key: nextDraftKey(),
        categoryId: category.id,
        name: category.name,
        amountText: '',
        dueDay: '1',
        custom: false,
      },
    ]);
  }

  function addCustom() {
    setDrafts((current) => [
      ...current,
      {
        key: nextDraftKey(),
        categoryId: needCategories[0]?.id ?? '',
        name: '',
        amountText: '',
        dueDay: '1',
        custom: true,
      },
    ]);
  }

  function updateDraft(key: string, patch: Partial<FixedDraft>) {
    setDrafts((current) =>
      current.map((draft) => (draft.key === key ? { ...draft, ...patch } : draft)),
    );
  }

  function removeDraft(key: string) {
    setDrafts((current) => current.filter((draft) => draft.key !== key));
  }

  if (session.isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-canvas">
        <Spinner className="size-7 text-needs" />
      </div>
    );
  }
  if (!session.data) return <Navigate to="/login" replace />;
  if (alreadyCompleted) return <Navigate to="/" replace />;

  const stepInfo = STEPS[step]!;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <BrandLockup compact />
          <div className="flex items-center gap-2">
            <span className="hidden text-xs font-semibold text-muted sm:inline">
              Paso {step + 1} de {STEPS.length}
            </span>
            <ThemeToggle />
            <button
              type="button"
              className="icon-btn"
              aria-label="Cerrar sesión"
              title="Cerrar sesión"
              onClick={() => void handleLogout()}
            >
              <LogOut className="size-[18px]" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="mx-auto max-w-3xl px-4 pb-3 sm:px-6">
          <ProgressBar value={(step + 1) / STEPS.length} color="var(--ink)" className="h-1.5" />
          <ol className="mt-2.5 hidden items-center justify-between gap-2 text-xs font-semibold sm:flex">
            {STEPS.map((item, index) => (
              <li
                key={item.label}
                className={cn(
                  'flex items-center gap-1.5',
                  index === step ? 'text-ink' : index < step ? 'text-ink-soft' : 'text-muted',
                )}
                aria-current={index === step ? 'step' : undefined}
              >
                <span
                  className={cn(
                    'flex size-5 items-center justify-center rounded-full text-[10px] font-extrabold',
                    index === step
                      ? 'bg-ink text-canvas'
                      : index < step
                        ? 'bg-savings-soft text-savings-ink'
                        : 'bg-surface-2 text-muted',
                  )}
                >
                  {index < step ? (
                    <Check className="size-3" strokeWidth={3} aria-hidden="true" />
                  ) : (
                    index + 1
                  )}
                </span>
                {item.label}
              </li>
            ))}
          </ol>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-6 sm:px-6 sm:py-10">
        <div key={step} className="animate-rise">
          <p className="text-xs font-bold tracking-wider text-needs-ink uppercase">
            {stepInfo.label}
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
            {stepInfo.title}
          </h1>

          <div className="mt-6">
            {step === 0 ? (
              <StepIncome
                incomeText={incomeText}
                onIncomeChange={setIncomeText}
                incomeType={incomeType}
                onIncomeTypeChange={setIncomeType}
                frequency={frequency}
                onFrequencyChange={setFrequency}
                firstPayDay={firstPayDay}
                onFirstPayDayChange={setFirstPayDay}
                incomeCents={incomeCents}
              />
            ) : null}

            {step === 1 ? (
              <StepFixed
                loading={categoriesQuery.isLoading}
                error={categoriesQuery.isError}
                onRetry={() => void categoriesQuery.refetch()}
                suggested={suggestedCategories}
                drafts={drafts}
                needCategories={needCategories}
                incomeCents={incomeCents}
                fixedNeedsCents={fixedNeedsCents}
                onAddSuggestion={addSuggestion}
                onAddCustom={addCustom}
                onUpdate={updateDraft}
                onRemove={removeDraft}
              />
            ) : null}

            {step === 2 && feasibility ? (
              <StepDiagnosis
                incomeCents={incomeCents}
                feasibility={feasibility}
                choice={diagnosisChoice}
                onChoiceChange={setDiagnosisChoice}
                onEditFixed={() => {
                  setError(null);
                  setStep(1);
                }}
              />
            ) : null}

            {step === 3 && allocation ? (
              <StepPlan
                incomeCents={incomeCents}
                rule={effectiveRule}
                allocation={allocation}
                fixedNeedsCents={fixedNeedsCents}
                frequency={frequency}
                firstPayDay={firstPayDay}
                adjusted={!areRulesEqual(effectiveRule, DEFAULT_RULE)}
              />
            ) : null}

            {step === 4 ? (
              <StepGoal
                hasPriorSavings={hasPriorSavings}
                onHasPriorSavingsChange={(value) => {
                  setError(null);
                  setHasPriorSavings(value);
                }}
                onSwitchToNoPriorSavings={() => {
                  setError(null);
                  setHasPriorSavings(false);
                  setWithGoal(false);
                  setPriorSavingsText('');
                }}
                priorSavingsText={priorSavingsText}
                onPriorSavingsTextChange={setPriorSavingsText}
                withGoal={withGoal}
                onWithGoalChange={setWithGoal}
                goalName={goalName}
                onGoalNameChange={setGoalName}
                goalTargetText={goalTargetText}
                onGoalTargetChange={setGoalTargetText}
                goalDeadline={goalDeadline}
                onGoalDeadlineChange={setGoalDeadline}
                suggestedGoalCents={suggestedGoalCents}
              />
            ) : null}
          </div>

          {error ? (
            <Callout tone="danger" className="mt-5">
              {error}
            </Callout>
          ) : null}

          <div className="mt-7 flex items-center justify-between gap-3">
            {step > 0 ? (
              <Button
                variant="ghost"
                icon={ArrowLeft}
                onClick={goBack}
                disabled={complete.isPending}
              >
                Atrás
              </Button>
            ) : (
              <span />
            )}
            {step === 2 &&
            feasibility &&
            !feasibility.feasible &&
            feasibility.fixedNeedsExceedIncomeCents > 0 ? (
              <Button icon={ArrowLeft} onClick={() => setStep(1)}>
                Ajustar gastos fijos
              </Button>
            ) : (
              <Button
                size="lg"
                loading={complete.isPending}
                onClick={goNext}
                icon={step === 4 ? Sparkles : undefined}
              >
                {step === 4
                  ? 'Entrar a AhorritosRD'
                  : step === 2
                    ? 'Ver mi plan'
                    : step === 1
                      ? 'Ver diagnóstico'
                      : 'Continuar'}
                {step !== 4 ? <ArrowRight className="size-[18px]" aria-hidden="true" /> : null}
              </Button>
            )}
          </div>
          {step === 4 ? (
            <p className="mt-3 text-center text-xs text-muted">
              Podrás cambiar tu ingreso, tu regla y tus gastos fijos en Ajustes cuando quieras.
            </p>
          ) : null}
        </div>
      </main>
      <BrandFooter className="mx-auto w-full max-w-3xl px-4 pb-8 sm:px-6" />
    </div>
  );
}

// ── Validación de borradores de fijos ───────────────────────────────────
function validateFixedDrafts(drafts: FixedDraft[]): string | null {
  for (const draft of drafts) {
    const label = draft.custom ? draft.name.trim() || 'gasto fijo' : draft.name;
    if (draft.custom && draft.name.trim().length < 2) {
      return 'Ponle un nombre a cada gasto fijo que agregues (mínimo 2 caracteres).';
    }
    if (!draft.categoryId) {
      return `Elige una categoría para "${label}".`;
    }
    const cents = parseAmountToCents(draft.amountText);
    if (cents === null || cents <= 0) {
      return `Escribe el monto mensual de "${label}" o quítalo de la lista.`;
    }
    const due = Number(draft.dueDay);
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      return `El día de vencimiento de "${label}" debe estar entre 1 y 31.`;
    }
  }
  return null;
}

// ── Paso 0: ingreso ─────────────────────────────────────────────────────
function StepIncome({
  incomeText,
  onIncomeChange,
  incomeType,
  onIncomeTypeChange,
  frequency,
  onFrequencyChange,
  firstPayDay,
  onFirstPayDayChange,
  incomeCents,
}: {
  incomeText: string;
  onIncomeChange: (value: string) => void;
  incomeType: 'FIXED' | 'VARIABLE';
  onIncomeTypeChange: (value: 'FIXED' | 'VARIABLE') => void;
  frequency: 'MONTHLY' | 'SEMIMONTHLY';
  onFrequencyChange: (value: 'MONTHLY' | 'SEMIMONTHLY') => void;
  firstPayDay: number;
  onFirstPayDayChange: (value: number) => void;
  incomeCents: number;
}) {
  const preview = incomeCents > 0 ? allocateIncome(incomeCents, DEFAULT_RULE) : null;
  return (
    <div className="space-y-5">
      <div className="card p-5 sm:p-6">
        <label className="label" htmlFor="ob-income">
          Ingreso neto mensual (lo que realmente te llega)
        </label>
        <MoneyInput
          id="ob-income"
          size="hero"
          value={incomeText}
          onValueChange={onIncomeChange}
          placeholder="0"
        />
        <p className="hint">
          Después de descuentos de nómina (AFP, SFS, ISR). Incluye tu sueldo fijo y, si aplica, un
          promedio conservador de ingresos variables.
        </p>

        {preview ? (
          <div className="mt-4 grid grid-cols-3 gap-2">
            {BUCKETS.map((bucket) => (
              <div key={bucket} className="rounded-2xl bg-surface-2 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-muted uppercase">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                    aria-hidden="true"
                  />
                  {BUCKET_META[bucket].shortLabel} · {BUCKET_META[bucket].defaultPercent} %
                </p>
                <p className="mt-1 text-sm font-extrabold text-ink tabular sm:text-base">
                  {formatDop(
                    bucket === 'NEEDS'
                      ? preview.needsCents
                      : bucket === 'WANTS'
                        ? preview.wantsCents
                        : preview.savingsCents,
                    { decimals: 'never' },
                  )}
                </p>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="card p-5 sm:p-6">
        <span className="label">¿Cómo recibes tu dinero?</span>
        <Segmented
          ariaLabel="Tipo de ingreso"
          className="w-full"
          value={incomeType}
          onChange={onIncomeTypeChange}
          options={[
            { value: 'FIXED', label: 'Fijo y predecible' },
            { value: 'VARIABLE', label: 'Variable' },
          ]}
        />
        <p className="hint">
          {incomeType === 'FIXED'
            ? 'Sueldo fijo cada mes: usamos tu ingreso neto para armar tus sobres.'
            : 'Si ganas por comisiones o freelance, usaremos lo que registres cada mes como base cuando supere tu estimado.'}
        </p>

        <span className="label mt-5">¿Cada cuándo te pagan?</span>
        <Segmented
          ariaLabel="Frecuencia de pago"
          className="w-full"
          value={frequency}
          onChange={onFrequencyChange}
          options={[
            { value: 'SEMIMONTHLY', label: 'Quincenal' },
            { value: 'MONTHLY', label: 'Mensual' },
          ]}
        />

        {frequency === 'SEMIMONTHLY' ? (
          <div className="mt-4 flex flex-col gap-3 rounded-2xl bg-surface-2 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <label className="text-sm font-bold text-ink" htmlFor="ob-payday">
                Primer día de pago
              </label>
              <p className="text-xs text-muted">
                El segundo pago asumimos que cae el último día del mes. Recibirás{' '}
                {incomeCents > 0
                  ? formatDop(Math.round(incomeCents / 2), { decimals: 'never' })
                  : 'la mitad'}{' '}
                en cada quincena.
              </p>
            </div>
            <select
              id="ob-payday"
              className="field w-full sm:w-36"
              value={firstPayDay}
              onChange={(event) => onFirstPayDayChange(Number(event.target.value))}
            >
              {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                <option key={day} value={day}>
                  Día {day}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <p className="hint">
            Un solo pago al mes: tu presupuesto se organiza por mes calendario completo.
          </p>
        )}
      </div>
    </div>
  );
}

// ── Paso 1: gastos fijos ────────────────────────────────────────────────
function StepFixed({
  loading,
  error,
  onRetry,
  suggested,
  drafts,
  needCategories,
  incomeCents,
  fixedNeedsCents,
  onAddSuggestion,
  onAddCustom,
  onUpdate,
  onRemove,
}: {
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  suggested: { suggestion: { categoryName: string; icon: string }; category: CategoryDTO }[];
  drafts: FixedDraft[];
  needCategories: CategoryDTO[];
  incomeCents: number;
  fixedNeedsCents: number;
  onAddSuggestion: (category: CategoryDTO) => void;
  onAddCustom: () => void;
  onUpdate: (key: string, patch: Partial<FixedDraft>) => void;
  onRemove: (key: string) => void;
}) {
  const needsAllocation =
    incomeCents > 0 ? allocateIncome(incomeCents, DEFAULT_RULE).needsCents : 0;
  const over = needsAllocation > 0 && fixedNeedsCents > needsAllocation;
  const addedIds = new Set(drafts.map((draft) => draft.categoryId));

  if (loading) {
    return (
      <div className="card flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner className="size-4" /> Preparando tus categorías…
      </div>
    );
  }
  if (error) {
    return (
      <Callout tone="danger">
        No pudimos cargar tus categorías.{' '}
        <button type="button" className="font-bold underline" onClick={onRetry}>
          Reintentar
        </button>
      </Callout>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm leading-relaxed text-muted">
        Son los pagos que llegan cada mes sí o sí: alquiler, servicios, teléfono, transporte,
        seguros o cuotas mínimas de deudas. Los reservamos dentro de tu sobre de{' '}
        <span className="font-semibold text-needs-ink">Necesidades</span> para que no te sorprendan.
      </p>

      {drafts.length > 0 ? (
        <div className="space-y-3">
          {drafts.map((draft) => {
            const category = needCategories.find((item) => item.id === draft.categoryId);
            return (
              <div key={draft.key} className="card-2 animate-rise p-4">
                <div className="mb-3 flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs">
                    <CategoryIcon name={category?.icon ?? 'receipt'} className="size-[18px]" />
                  </span>
                  {draft.custom ? (
                    <div className="min-w-0 flex-1">
                      <label className="sr-only" htmlFor={`${draft.key}-name`}>
                        Nombre del gasto fijo
                      </label>
                      <input
                        id={`${draft.key}-name`}
                        type="text"
                        className="field py-2"
                        placeholder="Nombre (ej.: Guardería)"
                        maxLength={60}
                        value={draft.name}
                        onChange={(event) => onUpdate(draft.key, { name: event.target.value })}
                      />
                    </div>
                  ) : (
                    <p className="min-w-0 flex-1 truncate text-[15px] font-bold text-ink">
                      {category?.name ?? draft.name}
                    </p>
                  )}
                  <button
                    type="button"
                    className="icon-btn size-9"
                    aria-label={`Quitar ${draft.custom ? draft.name || 'gasto fijo' : draft.name}`}
                    onClick={() => onRemove(draft.key)}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>

                {draft.custom ? (
                  <div className="mb-3">
                    <label className="label" htmlFor={`${draft.key}-cat`}>
                      Categoría
                    </label>
                    <select
                      id={`${draft.key}-cat`}
                      className="field py-2"
                      value={draft.categoryId}
                      onChange={(event) => onUpdate(draft.key, { categoryId: event.target.value })}
                    >
                      {needCategories.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="grid grid-cols-[1fr_7.25rem] gap-2.5">
                  <div>
                    <label className="label" htmlFor={`${draft.key}-amount`}>
                      Monto mensual
                    </label>
                    <MoneyInput
                      id={`${draft.key}-amount`}
                      value={draft.amountText}
                      onValueChange={(value) => onUpdate(draft.key, { amountText: value })}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className="label" htmlFor={`${draft.key}-day`}>
                      Vence el día
                    </label>
                    <input
                      id={`${draft.key}-day`}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={31}
                      className="field tabular"
                      value={draft.dueDay}
                      onChange={(event) => onUpdate(draft.key, { dueDay: event.target.value })}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="card p-4 sm:p-5">
        <p className="mb-3 text-[13px] font-bold text-ink-soft">
          {drafts.length === 0 ? 'Agrega tus gastos fijos más comunes' : 'Agregar otro gasto fijo'}
        </p>
        <div className="space-y-1.5">
          {suggested.map(({ category }) => {
            const added = addedIds.has(category.id);
            return (
              <div
                key={category.id}
                className={cn(
                  'flex items-center gap-3 rounded-2xl px-2 py-2 transition',
                  added ? 'opacity-45' : 'hover:bg-surface-2',
                )}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs">
                  <CategoryIcon name={category.icon} className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                  {category.name}
                </span>
                {added ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-savings-ink">
                    <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> Agregado
                  </span>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={Plus}
                    onClick={() => onAddSuggestion(category)}
                  >
                    Agregar
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onAddCustom}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line-strong px-3 py-2.5 text-sm font-semibold text-ink-soft transition hover:border-needs hover:text-needs-ink"
        >
          <Plus className="size-4" aria-hidden="true" />
          Agregar otro gasto fijo
        </button>
      </div>

      {incomeCents > 0 ? (
        <div
          className={cn(
            'rounded-2xl p-4 text-sm',
            over ? 'bg-warning-soft text-warning-ink' : 'bg-surface-2 text-ink-soft',
          )}
        >
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">Total de gastos fijos de necesidad</span>
            <span className="font-extrabold tabular">{formatDop(fixedNeedsCents)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-3 text-xs">
            <span>
              Tu {formatBpsPercent(DEFAULT_RULE.needsBps)} de Necesidades es{' '}
              {formatDop(needsAllocation)}
            </span>
            <span className="font-bold tabular">
              {over
                ? `Faltan ${formatDop(fixedNeedsCents - needsAllocation)}`
                : `Sobran ${formatDop(needsAllocation - fixedNeedsCents)}`}
            </span>
          </div>
          {over ? (
            <p className="mt-2 flex items-start gap-1.5 text-xs font-medium">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              No pasa nada: en el siguiente paso te proponemos una regla ajustada que respeta tu
              ahorro.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ── Paso 2: diagnóstico ─────────────────────────────────────────────────
function StepDiagnosis({
  incomeCents,
  feasibility,
  choice,
  onChoiceChange,
  onEditFixed,
}: {
  incomeCents: number;
  feasibility: ReturnType<typeof feasibilityCheck>;
  choice: 'ADJUSTED' | 'STRICT';
  onChoiceChange: (choice: 'ADJUSTED' | 'STRICT') => void;
  onEditFixed: () => void;
}) {
  const allocation = feasibility.allocation;

  if (feasibility.feasible) {
    return (
      <div className="space-y-4">
        <div className="card p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-savings-soft text-savings-ink">
              <CircleCheck className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-ink">Tu regla 50/30/20 cabe completa</h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">{feasibility.message}</p>
            </div>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile
            label="Fijos de necesidad"
            value={formatDop(feasibility.fixedNeedsCents)}
            sub={`${feasibility.fixedNeedsPct} % de tu ingreso`}
            color="var(--needs)"
          />
          <StatTile
            label="Tu sobre de Necesidades"
            value={formatDop(allocation.needsCents)}
            sub={formatBpsPercent(feasibility.rule.needsBps)}
            color="var(--needs)"
          />
          <StatTile
            label="Para necesidades variables"
            value={formatDop(feasibility.needsSurplusCents)}
            sub="Súper, transporte, salud…"
            color="var(--savings)"
          />
        </div>
        <Callout tone="success">
          Mantienes la regla estricta: {formatBpsPercent(DEFAULT_RULE.needsBps)} Necesidades,{' '}
          {formatBpsPercent(DEFAULT_RULE.wantsBps)} Deudas y{' '}
          {formatBpsPercent(DEFAULT_RULE.savingsBps)} para tu ahorro y deudas.
        </Callout>
      </div>
    );
  }

  if (feasibility.fixedNeedsExceedIncomeCents > 0) {
    return (
      <div className="space-y-4">
        <div className="card border-danger/30 p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger-ink">
              <TriangleAlert className="size-6" aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-ink">
                Tus gastos fijos superan tu ingreso
              </h2>
              <p className="mt-1 text-sm leading-relaxed text-muted">{feasibility.message}</p>
            </div>
          </div>
        </div>
        <Callout tone="warning">
          Antes de repartir tu sueldo en sobres necesitas que tus gastos fijos de necesidad quepan
          en tu ingreso neto. Revisa si puedes reducir un fijo (por ejemplo, renegociar una cuota o
          compartir vivienda), o si tu ingreso neto real es mayor.
        </Callout>
        <Button variant="secondary" icon={ArrowLeft} onClick={onEditFixed}>
          Volver a mis gastos fijos
        </Button>
      </div>
    );
  }

  const adjusted = feasibility.adjustedRule!;
  const adjustedAllocation = feasibility.adjustedAllocation!;
  const strictFits = feasibility.fixedNeedsCents <= allocation.needsCents;

  return (
    <div className="space-y-4">
      <Callout tone="warning">
        <p className="font-semibold">Tus gastos fijos no caben en el 50 % de Necesidades.</p>
        <p className="mt-1">{feasibility.message}</p>
      </Callout>

      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wide text-muted uppercase">
              Fijos de necesidad
            </p>
            <p className="mt-1 text-2xl font-extrabold text-ink tabular">
              {formatDop(feasibility.fixedNeedsCents)}
            </p>
            <p className="text-sm text-muted">
              = {feasibility.fixedNeedsPct} % de tu ingreso de {formatDop(incomeCents)}
            </p>
          </div>
          <div className="rounded-2xl bg-needs-soft px-3.5 py-2.5 text-right">
            <p className="text-[11px] font-bold text-needs-ink uppercase">Tu 50 % actual</p>
            <p className="text-lg font-extrabold text-needs-ink tabular">
              {formatDop(allocation.needsCents)}
            </p>
            <p className="text-xs font-semibold text-needs-ink">
              Faltan {formatDop(feasibility.needsGapCents)}
            </p>
          </div>
        </div>
      </div>

      <p className="text-sm font-bold text-ink">¿Cómo quieres manejarlo?</p>

      <button
        type="button"
        role="radio"
        aria-checked={choice === 'ADJUSTED'}
        onClick={() => onChoiceChange('ADJUSTED')}
        className={cn(
          'w-full rounded-3xl border-2 p-4 text-left transition sm:p-5',
          choice === 'ADJUSTED'
            ? 'border-needs bg-surface shadow-card'
            : 'border-line bg-surface/60 hover:border-line-strong',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-ink">
              Ajustar mi regla a {formatRuleLabel(adjusted)}
              <span className="chip bg-needs-soft text-needs-ink">Recomendado</span>
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Cubre tus fijos reales. Primero recorta Deudas y protege tu ahorro.
            </p>
          </div>
          <span
            className={cn(
              'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2',
              choice === 'ADJUSTED' ? 'border-needs bg-needs text-white' : 'border-line-strong',
            )}
            aria-hidden="true"
          >
            {choice === 'ADJUSTED' ? <Check className="size-3" strokeWidth={3} /> : null}
          </span>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {BUCKETS.map((bucket) => {
            const bps =
              bucket === 'NEEDS'
                ? adjusted.needsBps
                : bucket === 'WANTS'
                  ? adjusted.wantsBps
                  : adjusted.savingsBps;
            const cents =
              bucket === 'NEEDS'
                ? adjustedAllocation.needsCents
                : bucket === 'WANTS'
                  ? adjustedAllocation.wantsCents
                  : adjustedAllocation.savingsCents;
            return (
              <div key={bucket} className="rounded-2xl bg-surface-2 p-2.5">
                <p className="flex items-center gap-1.5 text-[11px] font-bold text-muted uppercase">
                  <span
                    className="size-2 rounded-full"
                    style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                    aria-hidden="true"
                  />
                  {BUCKET_META[bucket].shortLabel} {formatBpsPercent(bps)}
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-ink tabular">
                  {formatDop(cents, { decimals: 'never' })}
                </p>
              </div>
            );
          })}
        </div>
        <p
          className={cn(
            'mt-3 text-xs font-semibold',
            feasibility.savingsPreserved ? 'text-savings-ink' : 'text-warning-ink',
          )}
        >
          {feasibility.savingsPreserved
            ? `Tu ahorro se mantiene en ${formatBpsPercent(adjusted.savingsBps)}.`
            : `Con este ajuste tu ahorro baja a ${formatBpsPercent(adjusted.savingsBps)} (menos del ${formatBpsPercent(DEFAULT_RULE.savingsBps)} recomendado).`}
        </p>
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={choice === 'STRICT'}
        onClick={() => onChoiceChange('STRICT')}
        className={cn(
          'w-full rounded-3xl border-2 p-4 text-left transition sm:p-5',
          choice === 'STRICT'
            ? 'border-ink bg-surface shadow-card'
            : 'border-line bg-surface/60 hover:border-line-strong',
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[15px] font-extrabold text-ink">
              Mantener la regla 50/30/20 estricta
            </p>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              {strictFits
                ? 'Tus fijos caben en el 50 %.'
                : `Tus fijos quedarían por encima del sobre de Necesidades desde el día 1: te faltarían ${formatDop(feasibility.needsGapCents)}. No recomendado.`}
            </p>
          </div>
          <span
            className={cn(
              'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border-2',
              choice === 'STRICT' ? 'border-ink bg-ink text-canvas' : 'border-line-strong',
            )}
            aria-hidden="true"
          >
            {choice === 'STRICT' ? <Check className="size-3" strokeWidth={3} /> : null}
          </span>
        </div>
      </button>
    </div>
  );
}

function StatTile({
  label,
  value,
  sub,
  color,
}: {
  label: string;
  value: string;
  sub?: string;
  color: string;
}) {
  return (
    <div className="card-2 p-4">
      <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-muted uppercase">
        <span
          className="size-2 rounded-full"
          style={{ backgroundColor: color }}
          aria-hidden="true"
        />
        {label}
      </p>
      <p className="mt-1.5 text-xl font-extrabold text-ink tabular">{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-muted">{sub}</p> : null}
    </div>
  );
}

// ── Paso 3: plan ────────────────────────────────────────────────────────
function StepPlan({
  incomeCents,
  rule,
  allocation,
  fixedNeedsCents,
  frequency,
  firstPayDay,
  adjusted,
}: {
  incomeCents: number;
  rule: Rule;
  allocation: ReturnType<typeof allocateIncome>;
  fixedNeedsCents: number;
  frequency: 'MONTHLY' | 'SEMIMONTHLY';
  firstPayDay: number;
  adjusted: boolean;
}) {
  const amounts = {
    NEEDS: allocation.needsCents,
    WANTS: allocation.wantsCents,
    SAVINGS: allocation.savingsCents,
  } as const;
  const bps = { NEEDS: rule.needsBps, WANTS: rule.wantsBps, SAVINGS: rule.savingsBps } as const;
  const needsVariables = Math.max(0, allocation.needsCents - fixedNeedsCents);

  return (
    <div className="space-y-4">
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold tracking-wide text-muted uppercase">Tu regla</p>
            <p className="mt-0.5 text-3xl font-extrabold tracking-tight text-ink">
              {formatRuleLabel(rule)}
            </p>
          </div>
          <span
            className={cn(
              'chip',
              adjusted ? 'bg-needs-soft text-needs-ink' : 'bg-savings-soft text-savings-ink',
            )}
          >
            {adjusted ? 'Ajustada a tus fijos' : 'Estricta 50/30/20'}
          </span>
        </div>
        <p className="mt-2 text-sm text-muted">
          Sobre un ingreso neto de{' '}
          <span className="font-bold text-ink">{formatDop(incomeCents)}</span> al mes.
          {frequency === 'SEMIMONTHLY'
            ? ` Recibes unos ${formatDop(Math.round(incomeCents / 2), { decimals: 'never' })} cada quincena (día ${firstPayDay} y último día del mes).`
            : ' Recibes tu ingreso una vez al mes.'}
        </p>

        <div className="mt-5 space-y-3">
          {BUCKETS.map((bucket) => {
            const meta = BUCKET_META[bucket];
            const perPay = frequency === 'SEMIMONTHLY' ? Math.round(amounts[bucket] / 2) : null;
            return (
              <div key={bucket} className="rounded-2xl bg-surface-2 p-4">
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      'flex size-10 shrink-0 items-center justify-center rounded-full',
                      BUCKET_ICON_BG[bucket],
                    )}
                  >
                    <CategoryIcon name={meta.icon} className="size-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm font-extrabold text-ink">
                        {meta.label}{' '}
                        <span className="font-bold text-muted">
                          · {formatBpsPercent(bps[bucket])}
                        </span>
                      </p>
                      <p className="text-base font-extrabold text-ink tabular">
                        {formatDop(amounts[bucket])}
                      </p>
                    </div>
                    <ProgressBar
                      value={amounts[bucket] / incomeCents}
                      color={BUCKET_COLOR[bucket]}
                      className="mt-2 h-1.5"
                    />
                  </div>
                </div>
                <p className="mt-2.5 text-xs leading-relaxed text-muted">
                  {bucket === 'NEEDS' ? (
                    <>
                      Fijos:{' '}
                      <span className="font-semibold text-ink-soft">
                        {formatDop(fixedNeedsCents)}
                      </span>
                      {' · '}Variables (súper, transporte…):{' '}
                      <span className="font-semibold text-ink-soft">
                        {formatDop(needsVariables)}
                      </span>
                      {perPay !== null ? (
                        <>
                          {' · '}≈{' '}
                          <span className="font-semibold text-ink-soft">
                            {formatDop(perPay, { decimals: 'never' })}
                          </span>{' '}
                          por quincena
                        </>
                      ) : null}
                    </>
                  ) : bucket === 'WANTS' ? (
                    <>
                      {meta.description}
                      {perPay !== null ? (
                        <>
                          {' '}
                          ≈{' '}
                          <span className="font-semibold text-ink-soft">
                            {formatDop(perPay, { decimals: 'never' })}
                          </span>{' '}
                          por quincena.
                        </>
                      ) : null}
                    </>
                  ) : (
                    <>
                      {meta.description}
                      {perPay !== null ? (
                        <>
                          {' '}
                          ≈{' '}
                          <span className="font-semibold text-ink-soft">
                            {formatDop(perPay, { decimals: 'never' })}
                          </span>{' '}
                          por quincena.
                        </>
                      ) : null}
                    </>
                  )}
                </p>
              </div>
            );
          })}
        </div>
      </div>

      <Callout tone="info">
        Cada vez que registres un gasto o pagues un gasto fijo, AhorritosRD lo descuenta del sobre
        que le corresponde y te dice cuánto puedes gastar al día sin pasarte. Si un sobre se queda
        corto, te avisamos antes de que se descuadre todo el mes.
      </Callout>
    </div>
  );
}

// ── Paso 5: ahorro previo y primera meta ────────────────────────────────
function StepGoal({
  hasPriorSavings,
  onHasPriorSavingsChange,
  onSwitchToNoPriorSavings,
  priorSavingsText,
  onPriorSavingsTextChange,
  withGoal,
  onWithGoalChange,
  goalName,
  onGoalNameChange,
  goalTargetText,
  onGoalTargetChange,
  goalDeadline,
  onGoalDeadlineChange,
  suggestedGoalCents,
}: {
  hasPriorSavings: boolean | null;
  onHasPriorSavingsChange: (value: boolean) => void;
  onSwitchToNoPriorSavings: () => void;
  priorSavingsText: string;
  onPriorSavingsTextChange: (value: string) => void;
  withGoal: boolean;
  onWithGoalChange: (value: boolean) => void;
  goalName: string;
  onGoalNameChange: (value: string) => void;
  goalTargetText: string;
  onGoalTargetChange: (value: string) => void;
  goalDeadline: string;
  onGoalDeadlineChange: (value: string) => void;
  suggestedGoalCents: number;
}) {
  const priorCents = parseAmountToCents(priorSavingsText);
  const targetCents = parseAmountToCents(goalTargetText);
  const goalFields = (
    <GoalFields
      goalName={goalName}
      onGoalNameChange={onGoalNameChange}
      goalTargetText={goalTargetText}
      onGoalTargetChange={onGoalTargetChange}
      goalDeadline={goalDeadline}
      onGoalDeadlineChange={onGoalDeadlineChange}
      suggestedGoalCents={suggestedGoalCents}
      required={hasPriorSavings === true}
      priorSavingsCents={hasPriorSavings === true ? (priorCents ?? 0) : null}
      targetTooLow={
        hasPriorSavings === true &&
        priorCents !== null &&
        targetCents !== null &&
        targetCents < priorCents
      }
    />
  );

  return (
    <div className="space-y-4">
      <p className="text-sm leading-relaxed text-muted">
        Si ya tenías dinero apartado antes de registrarte, queremos guardarlo bien desde el
        principio: lo registramos como aporte inicial de una meta de ahorro.
      </p>

      <div
        role="radiogroup"
        aria-label="¿Ya tienes un ahorro previo?"
        className="grid gap-2 sm:grid-cols-2"
      >
        <button
          type="button"
          role="radio"
          aria-checked={hasPriorSavings === true}
          onClick={() => onHasPriorSavingsChange(true)}
          className={cn(
            'rounded-2xl border-2 p-4 text-left transition',
            hasPriorSavings === true
              ? 'border-savings bg-surface shadow-card'
              : 'border-line bg-surface/60 hover:border-line-strong',
          )}
        >
          <span className="block text-sm font-bold text-ink">Sí, ya tengo ahorro previo</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted">
            Lo guardamos como aporte inicial de una meta obligatoria.
          </span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={hasPriorSavings === false}
          onClick={() => onHasPriorSavingsChange(false)}
          className={cn(
            'rounded-2xl border-2 p-4 text-left transition',
            hasPriorSavings === false
              ? 'border-ink bg-surface shadow-card'
              : 'border-line bg-surface/60 hover:border-line-strong',
          )}
        >
          <span className="block text-sm font-bold text-ink">No tengo ahorro previo</span>
          <span className="mt-0.5 block text-xs leading-snug text-muted">
            Empiezo desde cero y puedo crear mi primera meta ahora o después.
          </span>
        </button>
      </div>

      {hasPriorSavings === true ? (
        <div className="card animate-rise space-y-4 p-5 sm:p-6">
          <div>
            <label className="label" htmlFor="ob-prior-savings">
              ¿Cuánto ahorro previo tienes?
            </label>
            <MoneyInput
              id="ob-prior-savings"
              size="lg"
              value={priorSavingsText}
              onValueChange={onPriorSavingsTextChange}
              placeholder="0"
            />
            <p className="hint">
              Lo guardaremos como aporte inicial de tu meta. No cuenta como ahorro de este mes.
            </p>
          </div>

          <Callout tone="info">
            Para que no quede dinero «en el aire», tu ahorro previo debe ir a una meta. Completa los
            datos de abajo para continuar.
          </Callout>

          {goalFields}
        </div>
      ) : hasPriorSavings === false ? (
        <>
          <button
            type="button"
            role="switch"
            aria-checked={withGoal}
            onClick={() => onWithGoalChange(!withGoal)}
            className="card flex w-full items-center justify-between gap-3 p-4 text-left"
          >
            <span>
              <span className="block text-sm font-bold text-ink">
                Crear mi primera meta de ahorro
              </span>
              <span className="block text-xs text-muted">
                También puedes entrar sin meta y crearla después desde Ahorro.
              </span>
            </span>
            <span
              className={cn(
                'relative h-6 w-11 shrink-0 rounded-full transition',
                withGoal ? 'bg-savings' : 'bg-line-strong',
              )}
              aria-hidden="true"
            >
              <span
                className={cn(
                  'absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform',
                  withGoal && 'translate-x-5',
                )}
              />
            </span>
          </button>

          {withGoal ? (
            <div className="card animate-rise space-y-4 p-5 sm:p-6">
              <GoalFields
                goalName={goalName}
                onGoalNameChange={onGoalNameChange}
                goalTargetText={goalTargetText}
                onGoalTargetChange={onGoalTargetChange}
                goalDeadline={goalDeadline}
                onGoalDeadlineChange={onGoalDeadlineChange}
                suggestedGoalCents={suggestedGoalCents}
                required={false}
                priorSavingsCents={null}
                targetTooLow={false}
              />
            </div>
          ) : (
            <Callout tone="neutral">
              Sin meta por ahora. Cuando quieras, crea una desde Ahorro y empieza a apartar parte de
              tu 20 %.
            </Callout>
          )}
        </>
      ) : (
        <Callout tone="neutral">Elige si ya tienes un ahorro previo para continuar.</Callout>
      )}

      {hasPriorSavings === true ? (
        <div className="text-center">
          <button
            type="button"
            onClick={onSwitchToNoPriorSavings}
            className="text-xs font-semibold text-muted underline decoration-line-strong underline-offset-4 transition hover:text-ink-soft"
          >
            Cambiar a «No tengo ahorro previo» / Configurar después
          </button>
        </div>
      ) : null}
    </div>
  );
}

function GoalFields({
  goalName,
  onGoalNameChange,
  goalTargetText,
  onGoalTargetChange,
  goalDeadline,
  onGoalDeadlineChange,
  suggestedGoalCents,
  required,
  priorSavingsCents,
  targetTooLow,
}: {
  goalName: string;
  onGoalNameChange: (value: string) => void;
  goalTargetText: string;
  onGoalTargetChange: (value: string) => void;
  goalDeadline: string;
  onGoalDeadlineChange: (value: string) => void;
  suggestedGoalCents: number;
  required: boolean;
  priorSavingsCents: number | null;
  targetTooLow: boolean;
}) {
  const suggestedText = suggestedGoalCents > 0 ? centsToInputValue(suggestedGoalCents) : '';
  return (
    <>
      <div>
        <label className="label" htmlFor="ob-goal-name">
          Nombre de la meta
          {required ? <span className="font-normal text-muted"> (obligatoria)</span> : null}
        </label>
        <input
          id="ob-goal-name"
          type="text"
          className="field"
          maxLength={60}
          value={goalName}
          placeholder="Fondo de emergencia"
          onChange={(event) => onGoalNameChange(event.target.value)}
        />
      </div>

      <div>
        <label className="label" htmlFor="ob-goal-target">
          ¿Cuánto quieres ahorrar en total?
        </label>
        <MoneyInput
          id="ob-goal-target"
          size="lg"
          value={goalTargetText}
          onValueChange={onGoalTargetChange}
          placeholder="0"
          invalid={targetTooLow}
        />
        {priorSavingsCents !== null && priorSavingsCents > 0 ? (
          <p className={cn('hint', targetTooLow && 'text-danger-ink')}>
            Debe ser al menos igual a tu ahorro previo ({formatDop(priorSavingsCents)}).
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-xs text-muted">
            Sugerencia: {EMERGENCY_FUND_MONTHS} meses de tus necesidades fijas ={' '}
            <span className="font-bold text-ink-soft">{formatDop(suggestedGoalCents)}</span>.
          </p>
          {suggestedText && goalTargetText !== suggestedText ? (
            <button
              type="button"
              className="text-xs font-bold text-savings-ink underline-offset-2 hover:underline"
              onClick={() => onGoalTargetChange(suggestedText)}
            >
              Usar sugerencia
            </button>
          ) : null}
        </div>
      </div>

      <div>
        <label className="label" htmlFor="ob-goal-deadline">
          Fecha límite <span className="font-normal text-muted">(opcional)</span>
        </label>
        <input
          id="ob-goal-deadline"
          type="date"
          className="field tabular sm:max-w-xs"
          min={todayISO()}
          max="2100-12-31"
          value={goalDeadline}
          onChange={(event) => onGoalDeadlineChange(event.target.value)}
        />
        <p className="hint">
          Si defines una fecha, te diremos cuánto aportar cada mes para lograrlo.
        </p>
      </div>
    </>
  );
}
