import {
  BUCKETS,
  BUCKET_META,
  DEFAULT_RULE,
  MAX_AMOUNT_CENTS,
  SURVEY_RULES,
  allocateIncome,
  areRulesEqual,
  bpsToPercent,
  feasibilityCheck,
  formatBpsPercent,
  formatDop,
  formatRuleLabel,
  isValidRule,
  parseAmountToCents,
  ruleSumBps,
  type Bucket,
  type CategoryDTO,
  type CategoryType,
  type Rule,
} from '@ahorritosrd/shared';
import {
  CalendarDays,
  Check,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircleHeart,
  Moon,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Shield,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  TriangleAlert,
  User,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuickAdd } from '../components/AppLayout';
import { CategorySheet } from '../components/CategorySheet';
import { useInstallGuide } from '../components/InstallPrompt';
import { TwoFactorSettings } from '../components/TwoFactorSettings';
import { useToast } from '../components/Toast';
import {
  Button,
  Callout,
  ConfirmDialog,
  ErrorState,
  InfoTip,
  MoneyInput,
  Segmented,
  Skeleton,
  Spinner,
  cn,
} from '../components/ui';
import { errorMessage } from '../lib/api';
import { currentMonthKey, monthTitle } from '../lib/format';
import { CategoryIcon } from '../lib/icons';
import { usePwaInstall } from '../lib/pwa';
import {
  useBudgetStatus,
  useCategories,
  useChangePassword,
  useDeleteCategory,
  useLogout,
  useSession,
  useUpdateProfile,
} from '../lib/queries';
import { BUCKET_CHIP, BUCKET_COLOR, BUCKET_ICON_BG, bucketDescription } from '../lib/status';
import { useTheme } from '../lib/theme';
import { useFeedbackSurvey, type FeedbackSurvey } from '../lib/survey';

// ── Pestañas ────────────────────────────────────────────────────────────
type TabKey = 'perfil' | 'regla' | 'categorias' | 'apariencia' | 'seguridad' | 'opinion';

interface TabMeta {
  key: TabKey;
  label: string;
  description: string;
  icon: LucideIcon;
}

const TABS: TabMeta[] = [
  { key: 'perfil', label: 'Perfil', description: 'Ingreso y ciclo de pago', icon: User },
  { key: 'regla', label: 'Regla 50/30/20', description: 'Porcentajes de tus sobres', icon: Wallet },
  { key: 'categorias', label: 'Categorías', description: 'Gastos e ingresos', icon: Tag },
  { key: 'apariencia', label: 'Apariencia', description: 'Tema claro u oscuro', icon: Palette },
  {
    key: 'seguridad',
    label: 'Seguridad',
    description: 'Acceso, contraseña y 2FA',
    icon: Shield,
  },
];

const SURVEY_TAB: TabMeta = {
  key: 'opinion',
  label: 'Opinión',
  description: 'Ayúdanos a mejorar',
  icon: MessageCircleHeart,
};

const ALL_TABS = [...TABS, SURVEY_TAB];
const TAB_KEYS = new Set<string>(ALL_TABS.map((tab) => tab.key));

function isTabKey(value: string | null): value is TabKey {
  return value !== null && TAB_KEYS.has(value);
}

export function SettingsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const survey = useFeedbackSurvey();
  const tabs = survey.visible ? ALL_TABS : TABS;
  const rawTab = searchParams.get('tab');
  const tab: TabKey =
    isTabKey(rawTab) && tabs.some((item) => item.key === rawTab) ? rawTab : 'perfil';

  function selectTab(next: TabKey) {
    setSearchParams(next === 'perfil' ? {} : { tab: next }, { replace: true });
  }

  return (
    <div>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
        <div className="min-w-0">
          <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">
            Ajustes
          </h1>
          <p className="mt-1 text-sm text-muted">
            Tu ingreso, tu regla de reparto, tus categorías, tu cuenta
            {tabs.length > TABS.length ? ' y tu opinión.' : '.'}
          </p>
        </div>
        <LogoutButton size="sm" />
      </header>

      {/* Navegación móvil */}
      <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden">
        {tabs.map((item) => {
          const active = item.key === tab;
          return (
            <button
              key={item.key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => selectTab(item.key)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-[13px] font-bold transition',
                active
                  ? 'border-ink bg-ink text-canvas'
                  : 'border-line bg-surface text-ink-soft hover:border-line-strong hover:bg-surface-2',
              )}
            >
              <item.icon className="size-4" aria-hidden="true" />
              {item.label}
            </button>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-[236px_minmax(0,1fr)] lg:items-start">
        {/* Navegación escritorio */}
        <nav
          className="card sticky top-8 hidden flex-col gap-1 p-2.5 lg:flex"
          aria-label="Secciones de ajustes"
        >
          {tabs.map((item) => {
            const active = item.key === tab;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => selectTab(item.key)}
                className={cn(
                  'flex items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition',
                  active
                    ? 'bg-ink text-canvas shadow-card'
                    : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                )}
              >
                <span
                  className={cn(
                    'flex size-9 shrink-0 items-center justify-center rounded-full transition',
                    active ? 'bg-canvas/15 text-canvas' : 'bg-surface-2 text-muted',
                  )}
                >
                  <item.icon className="size-[18px]" aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold">{item.label}</span>
                  <span
                    className={cn(
                      'block truncate text-[11px]',
                      active ? 'text-canvas/65' : 'text-muted',
                    )}
                  >
                    {item.description}
                  </span>
                </span>
              </button>
            );
          })}
        </nav>

        <div key={tab} className="animate-rise min-w-0">
          {tab === 'perfil' ? <ProfileSection /> : null}
          {tab === 'regla' ? <RuleSection /> : null}
          {tab === 'categorias' ? <CategoriesSection /> : null}
          {tab === 'apariencia' ? <AppearanceSection /> : null}
          {tab === 'seguridad' ? <SecuritySection /> : null}
          {tab === 'opinion' ? (
            <OpinionSection survey={survey} onDone={() => selectTab('perfil')} />
          ) : null}
        </div>
      </div>
    </div>
  );
}

// ── Opinión (encuesta de satisfacción) ──────────────────────────────────
function OpinionSection({ survey, onDone }: { survey: FeedbackSurvey; onDone: () => void }) {
  if (!survey.visible) return null;

  return (
    <section aria-label="Opinión">
      <SectionHeading
        title="Ayúdanos a mejorar"
        description="Tu opinión sobre la versión 1.0 nos ayuda a priorizar lo próximo."
      />
      <div className="card p-5 sm:p-6">
        <div className="flex items-start gap-3.5">
          <span
            className="hidden size-11 shrink-0 items-center justify-center rounded-2xl bg-needs-soft text-needs-ink sm:flex"
            aria-hidden="true"
          >
            <MessageCircleHeart className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-extrabold text-ink">
              ¿Nos ayudas a mejorar AhorritosRD?
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-muted">
              Cuéntanos qué te funciona, qué te gustaría mejorar y si recomendarías la app. Toma
              unos 2 minutos; no incluyas contraseñas, números de cuenta ni otros datos financieros
              sensibles.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a
                href={survey.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-primary btn-sm no-underline"
              >
                Responder encuesta
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </a>
              <Button
                variant="ghost"
                size="sm"
                icon={Check}
                onClick={() => {
                  survey.markAnswered();
                  onDone();
                }}
              >
                Ya respondí
              </Button>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-4">
        <InfoTip>
          Si cierras el aviso del tablero con «Ahora no», te lo volveremos a mostrar después de{' '}
          {SURVEY_RULES.cooldownDaysAfterDismiss} días. Si marcas «Ya respondí», no volverá a
          aparecer en este dispositivo.
        </InfoTip>
      </div>
    </section>
  );
}

// ── Encabezado de sección ───────────────────────────────────────────────
function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-extrabold tracking-tight text-ink sm:text-xl">{title}</h2>
        <p className="mt-0.5 text-sm text-muted">{description}</p>
      </div>
      {action ? <div className="flex items-center gap-2">{action}</div> : null}
    </div>
  );
}

// ── Cerrar sesión ───────────────────────────────────────────────────────
function LogoutButton({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const logout = useLogout();

  async function handleLogout() {
    try {
      await logout.mutateAsync();
    } finally {
      toast('Cerraste sesión. ¡Hasta pronto!', { tone: 'info' });
      navigate('/login', { replace: true });
    }
  }

  return (
    <Button
      variant="secondary"
      size={size}
      icon={LogOut}
      loading={logout.isPending}
      onClick={() => void handleLogout()}
    >
      Cerrar sesión
    </Button>
  );
}

// ── Perfil ──────────────────────────────────────────────────────────────
function ProfileSection() {
  const toast = useToast();
  const session = useSession();
  const updateProfile = useUpdateProfile();
  const profile = session.data?.profile;
  const user = session.data?.user;

  const [name, setName] = useState(user?.name ?? '');
  const [incomeText, setIncomeText] = useState(() =>
    profile ? (profile.monthlyNetIncomeCents / 100).toString() : '',
  );
  const [incomeType, setIncomeType] = useState<'FIXED' | 'VARIABLE'>(
    profile?.incomeType ?? 'FIXED',
  );
  const [frequency, setFrequency] = useState<'MONTHLY' | 'SEMIMONTHLY'>(
    profile?.frequency ?? 'SEMIMONTHLY',
  );
  const [firstPayDay, setFirstPayDay] = useState(profile?.firstPayDay ?? 15);
  const [error, setError] = useState<string | null>(null);

  if (!profile || !user) {
    return (
      <div className="card flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner className="size-4" /> Cargando tu perfil…
      </div>
    );
  }

  const incomeCents = parseAmountToCents(incomeText) ?? 0;
  const previewAllocation = incomeCents > 0 ? allocateIncome(incomeCents, profile.rule) : null;
  const dirty =
    name.trim() !== user.name ||
    incomeCents !== profile.monthlyNetIncomeCents ||
    incomeType !== profile.incomeType ||
    frequency !== profile.frequency ||
    (frequency === 'SEMIMONTHLY' && firstPayDay !== profile.firstPayDay);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setError('Escribe tu nombre (mínimo 2 caracteres).');
      return;
    }
    if (incomeCents <= 0) {
      setError('Escribe tu ingreso neto mensual en pesos (mayor que cero).');
      return;
    }
    if (incomeCents > MAX_AMOUNT_CENTS) {
      setError('Ese monto es demasiado alto. Revisa tu ingreso neto mensual.');
      return;
    }
    if (!Number.isInteger(firstPayDay) || firstPayDay < 1 || firstPayDay > 28) {
      setError('El primer día de pago debe estar entre 1 y 28.');
      return;
    }
    try {
      await updateProfile.mutateAsync({
        name: trimmedName,
        monthlyNetIncomeCents: incomeCents,
        incomeType,
        frequency,
        firstPayDay,
      });
      toast('Perfil actualizado.', { tone: 'success' });
      setName(trimmedName);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <section aria-label="Perfil">
      <SectionHeading
        title="Tu perfil"
        description="Con estos datos calculamos cuánto va a cada sobre y cómo se reparte tu ingreso."
      />

      <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
        <div className="card space-y-5 p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="settings-name">
                Nombre
              </label>
              <input
                id="settings-name"
                type="text"
                className="field"
                value={name}
                autoComplete="name"
                maxLength={80}
                placeholder="Ana Pérez"
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="settings-email">
                Correo electrónico
              </label>
              <input
                id="settings-email"
                type="email"
                className="field bg-surface-2"
                value={user.email}
                readOnly
                disabled
              />
              <p className="hint">El correo de tu cuenta no se puede cambiar desde aquí.</p>
            </div>
          </div>

          <div className="border-t border-line pt-5">
            <label className="label" htmlFor="settings-income">
              Ingreso neto mensual (lo que realmente te llega)
            </label>
            <div className="sm:max-w-sm">
              <MoneyInput
                id="settings-income"
                size="lg"
                value={incomeText}
                onValueChange={setIncomeText}
                placeholder="0"
              />
            </div>
            <p className="hint">
              Después de descuentos de nómina (AFP, SFS, ISR). Si tu ingreso varía, escribe un
              promedio conservador: cuando registres más ingresos en un mes, usaremos lo recibido
              como base.
            </p>

            {previewAllocation ? (
              <div className="mt-4 grid grid-cols-3 gap-2">
                {BUCKETS.map((bucket) => {
                  const cents =
                    bucket === 'NEEDS'
                      ? previewAllocation.needsCents
                      : bucket === 'WANTS'
                        ? previewAllocation.wantsCents
                        : previewAllocation.savingsCents;
                  return (
                    <div key={bucket} className="rounded-2xl bg-surface-2 p-3">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-muted uppercase">
                        <span
                          className="size-2 shrink-0 rounded-full"
                          style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{BUCKET_META[bucket].shortLabel}</span>
                      </p>
                      <p className="mt-1 truncate text-sm font-extrabold text-ink tabular">
                        {formatDop(cents, { decimals: 'never' })}
                      </p>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="border-t border-line pt-5">
            <span className="label">¿Cómo recibes tu dinero?</span>
            <Segmented
              ariaLabel="Tipo de ingreso"
              className="w-full sm:w-auto"
              value={incomeType}
              onChange={setIncomeType}
              options={[
                { value: 'FIXED', label: 'Fijo y predecible' },
                { value: 'VARIABLE', label: 'Variable' },
              ]}
            />
            <p className="hint">
              {incomeType === 'FIXED'
                ? 'Usamos tu ingreso neto mensual para armar tus sobres cada mes.'
                : 'Si ganas por comisiones o freelance, cada mes usaremos lo que registres cuando supere tu estimado.'}
            </p>
          </div>

          <div className="border-t border-line pt-5">
            <span className="label">¿Cada cuándo te pagan?</span>
            <Segmented
              ariaLabel="Frecuencia de pago"
              className="w-full sm:w-auto"
              value={frequency}
              onChange={setFrequency}
              options={[
                { value: 'SEMIMONTHLY', label: 'Quincenal' },
                { value: 'MONTHLY', label: 'Mensual' },
              ]}
            />
            {frequency === 'SEMIMONTHLY' ? (
              <div className="mt-3 flex flex-col gap-3 rounded-2xl bg-surface-2 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <label className="text-sm font-bold text-ink" htmlFor="settings-payday">
                    Primer día de pago
                  </label>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    El segundo pago asumimos que cae el último día del mes. Cada quincena recibirías
                    ≈{' '}
                    {formatDop(Math.round((incomeCents || profile.monthlyNetIncomeCents) / 2), {
                      decimals: 'never',
                    })}
                    .
                  </p>
                </div>
                <select
                  id="settings-payday"
                  className="field tabular w-full sm:w-36"
                  value={firstPayDay}
                  onChange={(event) => setFirstPayDay(Number(event.target.value))}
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

        {error ? <Callout tone="danger">{error}</Callout> : null}

        <div className="flex flex-wrap items-center justify-end gap-3">
          {!dirty ? (
            <span className="text-xs text-muted">No tienes cambios sin guardar.</span>
          ) : null}
          <Button type="submit" loading={updateProfile.isPending} disabled={!dirty}>
            Guardar cambios
          </Button>
        </div>
      </form>
    </section>
  );
}

// ── Regla 50/30/20 ──────────────────────────────────────────────────────
function parsePercentText(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const normalized = trimmed.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return value;
}

function percentTextFromBps(bps: number): string {
  return String(bpsToPercent(bps));
}

function ruleToTexts(rule: Rule): { needs: string; wants: string; savings: string } {
  return {
    needs: percentTextFromBps(rule.needsBps),
    wants: percentTextFromBps(rule.wantsBps),
    savings: percentTextFromBps(rule.savingsBps),
  };
}

function RuleSection() {
  const toast = useToast();
  const session = useSession();
  const updateProfile = useUpdateProfile();
  const budgetQuery = useBudgetStatus();
  const profile = session.data?.profile;

  const initialRule = profile?.rule ?? DEFAULT_RULE;
  const [needsText, setNeedsText] = useState(() => percentTextFromBps(initialRule.needsBps));
  const [wantsText, setWantsText] = useState(() => percentTextFromBps(initialRule.wantsBps));
  const [savingsText, setSavingsText] = useState(() => percentTextFromBps(initialRule.savingsBps));
  const [error, setError] = useState<string | null>(null);

  const activeNeedsFixed = (budgetQuery.data?.fixedExpenses ?? []).filter(
    (fixed) => fixed.active && fixed.category.bucket === 'NEEDS',
  );
  const fixedNeedsCents = activeNeedsFixed.reduce((sum, fixed) => sum + fixed.amountCents, 0);
  const fixedNeedsCount = activeNeedsFixed.length;

  if (!profile) {
    return (
      <div className="card flex items-center justify-center gap-2 p-10 text-sm text-muted">
        <Spinner className="size-4" /> Cargando tu regla…
      </div>
    );
  }

  const pNeeds = parsePercentText(needsText);
  const pWants = parsePercentText(wantsText);
  const pSavings = parsePercentText(savingsText);
  const allParsed = pNeeds !== null && pWants !== null && pSavings !== null;
  const candidate: Rule | null = allParsed
    ? {
        needsBps: Math.round(pNeeds * 100),
        wantsBps: Math.round(pWants * 100),
        savingsBps: Math.round(pSavings * 100),
      }
    : null;
  const sumBps = candidate ? ruleSumBps(candidate) : null;
  const sumOk = candidate !== null && isValidRule(candidate);
  const diffBps = sumBps !== null ? 10_000 - sumBps : null;

  const incomeCents = profile.monthlyNetIncomeCents;
  const preview = sumOk ? allocateIncome(incomeCents, candidate) : null;

  const fixedReady = budgetQuery.isSuccess;
  let feasibility: ReturnType<typeof feasibilityCheck> | null = null;
  if (sumOk && fixedReady && incomeCents > 0 && candidate !== null) {
    try {
      feasibility = feasibilityCheck({
        netMonthlyCents: incomeCents,
        fixedNeedsCents,
        rule: candidate,
      });
    } catch {
      feasibility = null;
    }
  }

  const dirty = candidate !== null && !areRulesEqual(candidate, profile.rule);
  const busy = updateProfile.isPending;

  function applyRule(rule: Rule) {
    const texts = ruleToTexts(rule);
    setNeedsText(texts.needs);
    setWantsText(texts.wants);
    setSavingsText(texts.savings);
    setError(null);
  }

  async function handleSave() {
    setError(null);
    if (!allParsed) {
      setError('Completa los tres porcentajes con números entre 0 y 100.');
      return;
    }
    if (!sumOk || candidate === null) {
      const delta = diffBps ?? 0;
      setError(
        delta > 0
          ? `Los porcentajes deben sumar 100 %. Falta ${formatBpsPercent(delta)}.`
          : `Los porcentajes deben sumar 100 %. Sobra ${formatBpsPercent(Math.abs(delta))}.`,
      );
      return;
    }
    if (!dirty) return;
    try {
      await updateProfile.mutateAsync({
        rule: candidate,
        ruleMode: areRulesEqual(candidate, DEFAULT_RULE) ? 'STRICT' : 'ADJUSTED',
      });
      applyRule(candidate);
      toast('Regla de reparto actualizada.', { tone: 'success' });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const suggestedRule =
    feasibility && !feasibility.feasible && feasibility.adjustedRule
      ? feasibility.adjustedRule
      : null;
  const suggestedApplies =
    suggestedRule !== null && candidate !== null && !areRulesEqual(suggestedRule, candidate);
  const isStrictDefault = candidate !== null && areRulesEqual(candidate, DEFAULT_RULE);

  return (
    <section aria-label="Regla de reparto">
      <SectionHeading
        title="Tu regla de reparto"
        description="La regla 50/30/20 es el punto de partida. Solo ajústala si tus gastos fijos de necesidad no caben en el 50 %."
      />

      <div className="space-y-4">
        {/* Resumen actual */}
        <div className="card flex flex-wrap items-center justify-between gap-4 p-5">
          <div className="flex items-center gap-3.5">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs-ink">
              <Wallet className="size-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-bold tracking-wide text-muted uppercase">
                Regla activa
              </p>
              <p className="text-xl font-extrabold tracking-tight text-ink">
                {formatRuleLabel(profile.rule)}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                'chip',
                profile.ruleMode === 'STRICT'
                  ? 'bg-savings-soft text-savings-ink'
                  : 'bg-needs-soft text-needs-ink',
              )}
            >
              {profile.ruleMode === 'STRICT' ? 'Estricta 50/30/20' : 'Ajustada a tus fijos'}
            </span>
            <span className="chip bg-surface-2 text-ink-soft">
              Ingreso base {formatDop(incomeCents, { decimals: 'never' })}
            </span>
          </div>
        </div>

        {/* Editor de porcentajes */}
        <div className="card p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-extrabold text-ink">Porcentajes de cada sobre</h3>
              <p className="mt-0.5 text-xs text-muted">
                Escribe cuánto de tu ingreso va a cada sobre. Deben sumar exactamente 100 %.
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              icon={RotateCcw}
              onClick={() => applyRule(DEFAULT_RULE)}
              disabled={busy}
            >
              Restablecer 50/30/20
            </Button>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            <PercentField
              id="rule-needs"
              bucket="NEEDS"
              label="Necesidades"
              hint="Fijos, súper, transporte, salud…"
              value={needsText}
              onValueChange={(value) => {
                setNeedsText(value);
                setError(null);
              }}
              disabled={busy}
            />
            <PercentField
              id="rule-wants"
              bucket="WANTS"
              label="Deudas"
              hint="Tarjetas, préstamos, cuotas…"
              value={wantsText}
              onValueChange={(value) => {
                setWantsText(value);
                setError(null);
              }}
              disabled={busy}
            />
            <PercentField
              id="rule-savings"
              bucket="SAVINGS"
              label="Ahorro y deudas"
              hint="Metas, fondo de emergencia, deudas…"
              value={savingsText}
              onValueChange={(value) => {
                setSavingsText(value);
                setError(null);
              }}
              disabled={busy}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-2 px-4 py-3">
            <span className="text-sm font-semibold text-ink-soft">
              {allParsed ? 'Suma de tus porcentajes' : 'Completa los tres porcentajes'}
            </span>
            {allParsed && sumBps !== null ? (
              <span
                className={cn(
                  'chip',
                  sumOk
                    ? 'bg-savings-soft text-savings-ink'
                    : (diffBps ?? 0) > 0
                      ? 'bg-warning-soft text-warning-ink'
                      : 'bg-danger-soft text-danger-ink',
                )}
              >
                {sumOk ? (
                  <>
                    <Check className="size-3.5" strokeWidth={3} aria-hidden="true" /> Suma{' '}
                    {formatBpsPercent(sumBps)} · perfecto
                  </>
                ) : (diffBps ?? 0) > 0 ? (
                  <>
                    <TriangleAlert className="size-3.5" aria-hidden="true" /> Suma{' '}
                    {formatBpsPercent(sumBps)} · falta {formatBpsPercent(diffBps ?? 0)}
                  </>
                ) : (
                  <>
                    <TriangleAlert className="size-3.5" aria-hidden="true" /> Suma{' '}
                    {formatBpsPercent(sumBps)} · sobra {formatBpsPercent(Math.abs(diffBps ?? 0))}
                  </>
                )}
              </span>
            ) : (
              <span className="chip bg-surface text-muted">—</span>
            )}
          </div>

          {preview ? (
            <div className="mt-4 grid grid-cols-3 gap-2">
              {BUCKETS.map((bucket) => {
                const cents =
                  bucket === 'NEEDS'
                    ? preview.needsCents
                    : bucket === 'WANTS'
                      ? preview.wantsCents
                      : preview.savingsCents;
                return (
                  <div key={bucket} className="rounded-2xl bg-surface-2 p-3">
                    <p className="flex items-center gap-1.5 text-[11px] font-bold tracking-wide text-muted uppercase">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{BUCKET_META[bucket].shortLabel}</span>
                    </p>
                    <p className="mt-1 truncate text-sm font-extrabold text-ink tabular sm:text-base">
                      {formatDop(cents, { decimals: 'never' })}
                    </p>
                    <p className="truncate text-[11px] text-muted">al mes</p>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Diagnóstico en vivo */}
        <div className="card p-5 sm:p-6">
          <h3 className="text-base font-extrabold text-ink">
            ¿Cabe tu regla con tus gastos fijos?
          </h3>
          <p className="mt-0.5 text-xs text-muted">
            Revisamos tus gastos fijos activos de Necesidades ({fixedNeedsCount}{' '}
            {fixedNeedsCount === 1 ? 'fijo' : 'fijos'}) contra el sobre que estás definiendo.
          </p>

          <div className="mt-4">
            {!allParsed ? (
              <Callout tone="neutral">
                Completa los tres porcentajes para revisar si tu regla cubre tus gastos fijos.
              </Callout>
            ) : !sumOk ? (
              <Callout tone="warning">
                Tu regla todavía no suma 100 %. Corrige los porcentajes para ver el diagnóstico.
              </Callout>
            ) : budgetQuery.isLoading ? (
              <div className="flex items-center gap-2 rounded-2xl bg-surface-2 p-4 text-sm text-muted">
                <Spinner className="size-4" /> Revisando tus gastos fijos…
              </div>
            ) : budgetQuery.isError ? (
              <Callout tone="danger">
                No pudimos cargar tus gastos fijos para el diagnóstico.{' '}
                <button
                  type="button"
                  className="font-bold underline"
                  onClick={() => void budgetQuery.refetch()}
                >
                  Reintentar
                </button>
              </Callout>
            ) : feasibility ? (
              feasibility.feasible ? (
                <Callout tone="success">
                  <p className="font-bold">Tu regla es viable.</p>
                  <p className="mt-0.5">
                    {fixedNeedsCents > 0
                      ? `Tus gastos fijos de necesidad (${formatDop(fixedNeedsCents)}) caben en tu sobre de Necesidades (${formatDop(feasibility.allocation.needsCents)}). Te quedan ${formatDop(feasibility.needsSurplusCents)} para necesidades variables.`
                      : 'No tienes gastos fijos de necesidad registrados, así que tu sobre de Necesidades queda completo para gastos variables.'}
                  </p>
                </Callout>
              ) : feasibility.fixedNeedsExceedIncomeCents > 0 ? (
                <Callout tone="danger">
                  <p className="font-bold">Tus gastos fijos superan tu ingreso neto.</p>
                  <p className="mt-0.5">{feasibility.message}</p>
                  <p className="mt-1">
                    Aumenta tu ingreso en la pestaña Perfil o reduce tus gastos fijos en
                    Presupuesto.
                  </p>
                </Callout>
              ) : (
                <div className="space-y-3">
                  <Callout tone="warning">
                    <p className="font-bold">
                      Tus gastos fijos no caben en ese porcentaje de Necesidades.
                    </p>
                    <p className="mt-0.5">{feasibility.message}</p>
                  </Callout>

                  {suggestedRule && suggestedApplies ? (
                    <div className="rounded-2xl border border-line bg-surface-2 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold tracking-wide text-muted uppercase">
                            Regla sugerida
                          </p>
                          <p className="text-lg font-extrabold tracking-tight text-ink">
                            {formatRuleLabel(suggestedRule)}
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={Sparkles}
                          onClick={() => applyRule(suggestedRule)}
                          disabled={busy}
                        >
                          Aplicar regla sugerida
                        </Button>
                      </div>
                      <div className="mt-3 grid grid-cols-3 gap-2">
                        {BUCKETS.map((bucket) => {
                          const bps =
                            bucket === 'NEEDS'
                              ? suggestedRule.needsBps
                              : bucket === 'WANTS'
                                ? suggestedRule.wantsBps
                                : suggestedRule.savingsBps;
                          const allocation = feasibility.adjustedAllocation;
                          const cents = allocation
                            ? bucket === 'NEEDS'
                              ? allocation.needsCents
                              : bucket === 'WANTS'
                                ? allocation.wantsCents
                                : allocation.savingsCents
                            : 0;
                          return (
                            <div key={bucket} className="rounded-xl bg-surface p-2.5">
                              <p className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-muted uppercase">
                                <span
                                  className="size-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                                  aria-hidden="true"
                                />
                                <span className="truncate">
                                  {BUCKET_META[bucket].shortLabel} {formatBpsPercent(bps)}
                                </span>
                              </p>
                              <p className="mt-0.5 truncate text-[13px] font-extrabold text-ink tabular">
                                {formatDop(cents, { decimals: 'never' })}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                      <p className="mt-2.5 text-xs leading-relaxed text-muted">
                        {feasibility.savingsPreserved
                          ? `Tu ahorro se mantiene en ${formatBpsPercent(suggestedRule.savingsBps)} y el recorte sale de Deudas.`
                          : `Con este ajuste tu ahorro queda en ${formatBpsPercent(suggestedRule.savingsBps)}, por debajo del ${formatBpsPercent(DEFAULT_RULE.savingsBps)} recomendado.`}
                        {fixedNeedsCount > 0
                          ? ' También puedes revisar tus gastos fijos en Presupuesto.'
                          : ''}
                      </p>
                    </div>
                  ) : null}

                  <p className="text-xs leading-relaxed text-muted">
                    Puedes guardar tu regla así, pero tus gastos fijos quedarían por encima del
                    sobre de Necesidades desde el día 1 (te faltarían{' '}
                    <span className="font-bold text-ink-soft">
                      {formatDop(feasibility.needsGapCents)}
                    </span>
                    ).
                  </p>
                </div>
              )
            ) : null}
          </div>

          {sumOk && candidate && candidate.savingsBps < DEFAULT_RULE.savingsBps ? (
            <Callout tone="warning" className="mt-3">
              Tu ahorro quedaría en {formatBpsPercent(candidate.savingsBps)}, por debajo del{' '}
              {formatBpsPercent(DEFAULT_RULE.savingsBps)} recomendado. El ahorro es lo último que
              conviene recortar.
            </Callout>
          ) : null}
        </div>

        {error ? <Callout tone="danger">{error}</Callout> : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <InfoTip>
            La regla estricta 50/30/20 se guarda como «Estricta». Cualquier otro reparto se guarda
            como «Ajustada a tus fijos».
          </InfoTip>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3">
          {sumOk && !dirty ? (
            <span className="text-xs text-muted">
              {isStrictDefault
                ? 'Usas la regla estricta 50/30/20.'
                : 'Esta regla ya está guardada.'}
            </span>
          ) : null}
          <Button onClick={() => void handleSave()} loading={busy} disabled={!dirty || !allParsed}>
            Guardar regla
          </Button>
        </div>
      </div>
    </section>
  );
}

function PercentField({
  id,
  bucket,
  label,
  hint,
  value,
  onValueChange,
  disabled,
}: {
  id: string;
  bucket: Bucket;
  label: string;
  hint: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="rounded-2xl border border-line bg-surface-2/60 p-3.5">
      <label htmlFor={id} className="flex items-center gap-2 text-[13px] font-bold text-ink">
        <span
          className="size-2.5 shrink-0 rounded-full"
          style={{ backgroundColor: BUCKET_COLOR[bucket] }}
          aria-hidden="true"
        />
        {label}
      </label>
      <div className="relative mt-2">
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          disabled={disabled}
          onChange={(event) => onValueChange(event.target.value.replace(/[^\d.,]/g, ''))}
          className="field tabular pr-9 text-lg font-extrabold"
          placeholder="0"
          aria-describedby={`${id}-hint`}
        />
        <span
          className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2 text-sm font-bold text-muted"
          aria-hidden="true"
        >
          %
        </span>
      </div>
      <p id={`${id}-hint`} className="mt-1.5 text-[11px] leading-snug text-muted">
        {hint}
      </p>
    </div>
  );
}

// ── Categorías ──────────────────────────────────────────────────────────
function CategoriesSection() {
  const toast = useToast();
  const month = currentMonthKey();
  const categoriesQuery = useCategories(month);
  const deleteCategory = useDeleteCategory();
  const quickAdd = useQuickAdd();

  const [type, setType] = useState<CategoryType>('EXPENSE');
  const [sheet, setSheet] = useState<{ open: boolean; category: CategoryDTO | null }>({
    open: false,
    category: null,
  });
  const [deleteTarget, setDeleteTarget] = useState<CategoryDTO | null>(null);

  const categories = categoriesQuery.data ?? [];
  const expenseCategories = categories.filter((category) => category.type === 'EXPENSE');
  const incomeCategories = categories.filter((category) => category.type === 'INCOME');

  async function handleDelete() {
    if (!deleteTarget) return;
    try {
      await deleteCategory.mutateAsync(deleteTarget.id);
      toast(`Categoría «${deleteTarget.name}» eliminada.`, { tone: 'success' });
      setDeleteTarget(null);
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
      setDeleteTarget(null);
    }
  }

  function openCreate() {
    setSheet({ open: true, category: null });
  }

  return (
    <section aria-label="Categorías">
      <SectionHeading
        title="Categorías"
        description="Organiza tus gastos e ingresos. Cada gasto pertenece a un sobre y puedes personalizar nombre, icono y sobre."
        action={
          <Button icon={Plus} onClick={openCreate}>
            Nueva categoría
          </Button>
        }
      />

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Segmented
          ariaLabel="Tipo de categoría"
          value={type}
          onChange={setType}
          options={[
            { value: 'EXPENSE', label: `Gastos (${expenseCategories.length})` },
            { value: 'INCOME', label: `Ingresos (${incomeCategories.length})` },
          ]}
        />
        <span className="text-xs text-muted">Gastos de {monthTitle(month).toLowerCase()}</span>
      </div>

      {categoriesQuery.isLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 rounded-3xl" />
          <Skeleton className="h-64 rounded-3xl" />
          <Skeleton className="h-52 rounded-3xl" />
        </div>
      ) : categoriesQuery.isError ? (
        <ErrorState
          message="No pudimos cargar tus categorías."
          onRetry={() => void categoriesQuery.refetch()}
        />
      ) : type === 'EXPENSE' ? (
        <div className="space-y-4">
          {BUCKETS.map((bucket) => {
            const rows = expenseCategories.filter((category) => category.bucket === bucket);
            return (
              <div key={bucket} className="card overflow-hidden">
                <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="size-2.5 rounded-full"
                      style={{ backgroundColor: BUCKET_COLOR[bucket] }}
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-extrabold text-ink">
                      {BUCKET_META[bucket].overName}
                    </h3>
                    <span className="chip bg-surface px-2 py-0.5 text-[10.5px] text-muted">
                      {rows.length}
                    </span>
                  </div>
                  <span className="hidden text-[11px] text-muted sm:block">
                    {bucketDescription(bucket)}
                  </span>
                </div>
                {rows.length === 0 ? (
                  <p className="px-4 py-5 text-center text-xs text-muted">
                    No tienes categorías en este sobre.
                  </p>
                ) : (
                  <ul className="divide-y divide-line/70">
                    {rows.map((category) => (
                      <CategoryRow
                        key={category.id}
                        category={category}
                        onEdit={() => setSheet({ open: true, category })}
                        onDelete={() => setDeleteTarget(category)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-line bg-surface-2/50 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-savings" aria-hidden="true" />
              <h3 className="text-sm font-extrabold text-ink">Ingresos</h3>
              <span className="chip bg-surface px-2 py-0.5 text-[10.5px] text-muted">
                {incomeCategories.length}
              </span>
            </div>
            <span className="hidden text-[11px] text-muted sm:block">
              De dónde llega tu dinero: salario, freelance, bonos…
            </span>
          </div>
          {incomeCategories.length === 0 ? (
            <p className="px-4 py-5 text-center text-xs text-muted">
              No tienes categorías de ingreso. Crea una para registrar dinero que recibes.
            </p>
          ) : (
            <ul className="divide-y divide-line/70">
              {incomeCategories.map((category) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  onEdit={() => setSheet({ open: true, category })}
                  onDelete={() => setDeleteTarget(category)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="mt-4">
        <InfoTip>
          Las categorías predeterminadas se pueden editar (nombre, icono y sobre), pero no eliminar.
          Una categoría personalizada solo se puede eliminar si no tiene movimientos ni gastos fijos
          asociados. ¿Quieres registrar un gasto con una categoría nueva?{' '}
          <button
            type="button"
            className="font-bold text-needs-ink underline-offset-2 hover:underline"
            onClick={() => quickAdd.openCreate({ type })}
          >
            Crear un movimiento
          </button>
          .
        </InfoTip>
      </div>

      <CategorySheet
        open={sheet.open}
        onClose={() => setSheet((current) => ({ ...current, open: false }))}
        category={sheet.category}
        defaultType={type}
        defaultBucket={type === 'EXPENSE' ? (sheet.category?.bucket ?? 'WANTS') : 'WANTS'}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={deleteTarget ? `¿Eliminar «${deleteTarget.name}»?` : '¿Eliminar categoría?'}
        description={
          <>
            Solo se puede eliminar si no tiene movimientos ni gastos fijos asociados. Esta acción no
            se puede deshacer.
          </>
        }
        confirmLabel={deleteCategory.isPending ? 'Eliminando…' : 'Sí, eliminar'}
        loading={deleteCategory.isPending}
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleteTarget(null)}
      />
    </section>
  );
}

function CategoryRow({
  category,
  onEdit,
  onDelete,
}: {
  category: CategoryDTO;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const isIncome = category.type === 'INCOME';
  const bucket = category.bucket;
  const spent = category.spentThisMonthCents ?? 0;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          isIncome || !bucket ? 'bg-savings-soft text-savings' : BUCKET_ICON_BG[bucket],
        )}
      >
        <CategoryIcon name={category.icon} className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate text-sm font-bold text-ink">{category.name}</p>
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
          {category.isSystem ? (
            <span className="rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold text-muted">
              Predeterminada
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted">
          {isIncome
            ? 'Categoría de ingreso'
            : spent > 0
              ? `Gastado este mes: ${formatDop(spent)}`
              : 'Sin gastos este mes'}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          className="icon-btn size-9"
          aria-label={`Editar ${category.name}`}
          title="Editar categoría"
          onClick={onEdit}
        >
          <Pencil className="size-4" aria-hidden="true" />
        </button>
        {!category.isSystem ? (
          <button
            type="button"
            className="icon-btn size-9 text-muted hover:text-danger-ink"
            aria-label={`Eliminar ${category.name}`}
            title="Eliminar categoría"
            onClick={onDelete}
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </li>
  );
}

// ── Apariencia ──────────────────────────────────────────────────────────
function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  const { installed, canPrompt, environment, inAppBrowser } = usePwaInstall();
  const { openInstallGuide } = useInstallGuide();

  let installHint = 'Tenla a un toque en tu pantalla de inicio y ábrela a pantalla completa.';
  if (installed) {
    installHint = 'AhorritosRD ya está instalada en este dispositivo.';
  } else if (inAppBrowser) {
    installHint = `Estás dentro de ${inAppBrowser}: abre el enlace en tu navegador para instalarla.`;
  } else if (environment === 'ios') {
    installHint =
      'Añádela a tu pantalla de inicio desde Compartir → Añadir a pantalla de inicio en Safari.';
  }

  return (
    <section aria-label="Apariencia">
      <SectionHeading
        title="Apariencia"
        description="Elige cómo se ve AhorritosRD en este dispositivo. El tema se guarda para tu próxima visita."
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <ThemeOption
          mode="light"
          title="Tema claro"
          description="Luminoso y limpio, ideal para el día a día."
          selected={theme === 'light'}
          onSelect={() => setTheme('light')}
          icon={Sun}
        />
        <ThemeOption
          mode="dark"
          title="Tema oscuro"
          description="Suave para la vista, perfecto para la noche."
          selected={theme === 'dark'}
          onSelect={() => setTheme('dark')}
          icon={Moon}
        />
      </div>

      <div className="mt-4">
        <InfoTip>
          AhorritosRD respeta el tema de tu sistema la primera vez que entras. También puedes
          cambiarlo al vuelo con el botón de sol/luna de la cabecera; recordaremos tu preferencia en
          este navegador.
        </InfoTip>
      </div>

      <div className="card mt-4 flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex min-w-0 items-start gap-3.5">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-2xl shadow-card"
          />
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-ink">Instalar aplicación</h3>
            <p className="mt-0.5 text-xs leading-relaxed text-muted">{installHint}</p>
          </div>
        </div>
        {installed ? (
          <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-savings-soft px-3 py-1.5 text-xs font-bold text-savings-ink sm:self-auto">
            <Check className="size-3.5" aria-hidden="true" /> Instalada
          </span>
        ) : (
          <Button variant="secondary" icon={Download} onClick={openInstallGuide}>
            {canPrompt ? 'Instalar app' : 'Ver cómo instalar'}
          </Button>
        )}
      </div>
    </section>
  );
}

function ThemeOption({
  mode,
  title,
  description,
  selected,
  onSelect,
  icon: Icon,
}: {
  mode: 'light' | 'dark';
  title: string;
  description: string;
  selected: boolean;
  onSelect: () => void;
  icon: LucideIcon;
}) {
  const palette =
    mode === 'light'
      ? {
          canvas: '#f6f5f1',
          surface: '#ffffff',
          surface2: '#f0eee8',
          ink: '#101828',
          muted: '#d0d5dd',
          line: '#e7e5df',
        }
      : {
          canvas: '#0a0e17',
          surface: '#111826',
          surface2: '#192234',
          ink: '#f2f4f7',
          muted: '#344054',
          line: '#1f2a3c',
        };

  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        'group rounded-3xl border-2 p-3 text-left transition active:scale-[0.99]',
        selected
          ? 'border-ink bg-surface shadow-card'
          : 'border-line bg-surface/60 hover:border-line-strong',
      )}
    >
      {/* Mini vista previa */}
      <div
        className="relative h-36 overflow-hidden rounded-2xl p-3"
        style={{ backgroundColor: palette.canvas }}
        aria-hidden="true"
      >
        <div className="flex h-full gap-2">
          <div
            className="hidden w-12 flex-col gap-1.5 rounded-xl p-2 sm:flex"
            style={{ backgroundColor: palette.surface }}
          >
            <div className="h-3 w-6 rounded-full" style={{ backgroundColor: '#2f6bff' }} />
            <div
              className="mt-1 h-1.5 w-full rounded-full"
              style={{ backgroundColor: palette.muted }}
            />
            <div className="h-1.5 w-3/4 rounded-full" style={{ backgroundColor: palette.muted }} />
            <div className="h-1.5 w-5/6 rounded-full" style={{ backgroundColor: palette.muted }} />
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="h-2 w-16 rounded-full" style={{ backgroundColor: palette.ink }} />
              <div
                className="h-4 w-12 rounded-full"
                style={{ backgroundColor: palette.surface2 }}
              />
            </div>
            <div
              className="flex flex-1 items-center gap-2.5 rounded-xl p-2.5"
              style={{ backgroundColor: palette.surface }}
            >
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full border-[5px] border-[#2f6bff] border-r-[#ff8a3d] border-b-[#12b76a]">
                <div className="h-2 w-5 rounded-full" style={{ backgroundColor: palette.ink }} />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div
                  className="h-1.5 w-full rounded-full"
                  style={{ backgroundColor: palette.surface2 }}
                >
                  <div className="h-full w-2/3 rounded-full bg-[#2f6bff]" />
                </div>
                <div
                  className="h-1.5 w-full rounded-full"
                  style={{ backgroundColor: palette.surface2 }}
                >
                  <div className="h-full w-1/3 rounded-full bg-[#ff8a3d]" />
                </div>
                <div
                  className="h-1.5 w-full rounded-full"
                  style={{ backgroundColor: palette.surface2 }}
                >
                  <div className="h-full w-1/2 rounded-full bg-[#12b76a]" />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {['#2f6bff', '#ff8a3d', '#12b76a'].map((color) => (
                <div
                  key={color}
                  className="h-6 rounded-lg"
                  style={{ backgroundColor: palette.surface }}
                >
                  <div
                    className="m-1.5 ml-2 h-1.5 w-1/2 rounded-full"
                    style={{ backgroundColor: color }}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-3 flex items-start gap-3 px-1 pb-1">
        <span
          className={cn(
            'flex size-9 shrink-0 items-center justify-center rounded-full',
            selected ? 'bg-ink text-canvas' : 'bg-surface-2 text-ink-soft',
          )}
        >
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-extrabold text-ink">{title}</p>
          <p className="mt-0.5 text-xs leading-snug text-muted">{description}</p>
        </div>
        <span
          className={cn(
            'mt-1 flex size-5 shrink-0 items-center justify-center rounded-full border-2',
            selected ? 'border-ink bg-ink text-canvas' : 'border-line-strong',
          )}
          aria-hidden="true"
        >
          {selected ? <Check className="size-3" strokeWidth={3} /> : null}
        </span>
      </div>
    </button>
  );
}

// ── Seguridad y cuenta ──────────────────────────────────────────────────
function SecuritySection() {
  const toast = useToast();
  const session = useSession();
  const changePassword = useChangePassword();
  const user = session.data?.user;
  const hasPassword = user?.hasPassword ?? true;
  const googleLinked = user?.googleLinked ?? false;

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!currentPassword) {
      setError('Escribe tu contraseña actual.');
      return;
    }
    if (newPassword.length < 8) {
      setError('La nueva contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('La nueva contraseña debe ser distinta a la actual.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('La confirmación no coincide con la nueva contraseña.');
      return;
    }
    try {
      await changePassword.mutateAsync({
        currentPassword,
        newPassword,
      });
      toast('Contraseña actualizada. Cerramos tus otras sesiones.', { tone: 'success' });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowPasswords(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const memberSince = user
    ? new Intl.DateTimeFormat('es-DO', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(new Date(user.createdAt))
    : '';

  return (
    <section aria-label="Seguridad y cuenta">
      <SectionHeading
        title="Seguridad y cuenta"
        description="Contraseña, verificación en dos pasos, acceso con Google y datos de tu cuenta."
      />

      <div className="space-y-4">
        {hasPassword ? (
          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="card p-5 sm:p-6"
            noValidate
          >
            <div className="flex items-start gap-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs-ink">
                <KeyRound className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold text-ink">Cambiar contraseña</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Al cambiarla se cierran las demás sesiones abiertas en otros dispositivos. Esta
                  sesión se mantiene activa.
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end">
              <button
                type="button"
                onClick={() => setShowPasswords((value) => !value)}
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold text-ink-soft transition hover:bg-surface-2"
              >
                {showPasswords ? (
                  <EyeOff className="size-4" aria-hidden="true" />
                ) : (
                  <Eye className="size-4" aria-hidden="true" />
                )}
                {showPasswords ? 'Ocultar contraseñas' : 'Mostrar contraseñas'}
              </button>
            </div>

            <div className="mt-2 grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2 sm:max-w-sm">
                <label className="label" htmlFor="pwd-current">
                  Contraseña actual
                </label>
                <input
                  id="pwd-current"
                  type={showPasswords ? 'text' : 'password'}
                  className="field"
                  value={currentPassword}
                  autoComplete="current-password"
                  placeholder="Tu contraseña actual"
                  onChange={(event) => setCurrentPassword(event.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="pwd-new">
                  Nueva contraseña
                </label>
                <input
                  id="pwd-new"
                  type={showPasswords ? 'text' : 'password'}
                  className="field"
                  value={newPassword}
                  autoComplete="new-password"
                  placeholder="Mínimo 8 caracteres"
                  onChange={(event) => setNewPassword(event.target.value)}
                  required
                />
              </div>
              <div>
                <label className="label" htmlFor="pwd-confirm">
                  Repite la nueva contraseña
                </label>
                <input
                  id="pwd-confirm"
                  type={showPasswords ? 'text' : 'password'}
                  className="field"
                  value={confirmPassword}
                  autoComplete="new-password"
                  placeholder="Escríbela otra vez"
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  required
                />
              </div>
            </div>

            {error ? (
              <Callout tone="danger" className="mt-4">
                {error}
              </Callout>
            ) : null}

            <div className="mt-5 flex justify-end">
              <Button
                type="submit"
                loading={changePassword.isPending}
                icon={Lock}
                disabled={!currentPassword || !newPassword || !confirmPassword}
              >
                Actualizar contraseña
              </Button>
            </div>
          </form>
        ) : (
          <div className="card p-5 sm:p-6">
            <div className="flex items-start gap-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs-ink">
                <KeyRound className="size-[18px]" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-extrabold text-ink">Entras con Google</h3>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  Tu cuenta no tiene contraseña local. Usa «Continuar con Google» en la pantalla de
                  inicio de sesión para entrar desde cualquier dispositivo.
                </p>
              </div>
            </div>
          </div>
        )}

        <TwoFactorSettings hasPassword={hasPassword} googleLinked={googleLinked} />

        {/* Cuenta */}
        <div className="card p-5 sm:p-6">
          <div className="flex items-start gap-3.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-ink-soft">
              <User className="size-[18px]" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-extrabold text-ink">Tu cuenta</h3>
              <p className="mt-0.5 text-xs text-muted">
                AhorritosRD es un proyecto de portafolio. Estos son los datos de tu cuenta.
              </p>
            </div>
          </div>

          {user ? (
            <dl className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 rounded-2xl bg-surface-2 p-3.5">
                <dt className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-muted uppercase">
                  <User className="size-3.5" aria-hidden="true" /> Nombre
                </dt>
                <dd className="mt-1 truncate text-sm font-extrabold text-ink">{user.name}</dd>
              </div>
              <div className="min-w-0 rounded-2xl bg-surface-2 p-3.5">
                <dt className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-muted uppercase">
                  <Mail className="size-3.5" aria-hidden="true" /> Correo
                </dt>
                <dd className="mt-1 truncate text-sm font-extrabold text-ink" title={user.email}>
                  {user.email}
                </dd>
              </div>
              <div className="min-w-0 rounded-2xl bg-surface-2 p-3.5">
                <dt className="flex items-center gap-1.5 text-[10.5px] font-bold tracking-wide text-muted uppercase">
                  <CalendarDays className="size-3.5" aria-hidden="true" /> Miembro desde
                </dt>
                <dd className="mt-1 truncate text-sm font-extrabold text-ink">{memberSince}</dd>
              </div>
            </dl>
          ) : null}

          {user ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {googleLinked ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-needs-soft px-2.5 py-1 text-[11px] font-bold text-needs-ink">
                  <Check className="size-3.5" aria-hidden="true" /> Google vinculado
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-bold text-ink-soft">
                <KeyRound className="size-3.5" aria-hidden="true" />
                {hasPassword ? 'Contraseña local' : 'Solo Google'}
              </span>
            </div>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <p className="text-xs leading-relaxed text-muted">
              ¿Vas a usar otro dispositivo? Cierra sesión aquí y entra de nuevo allá.
            </p>
            <LogoutButton />
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl bg-surface-2 p-3.5 text-xs leading-relaxed text-muted">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Tu sesión vence tras 30 días sin actividad y se renueva con cada visita.{' '}
            {hasPassword
              ? 'Nunca guardamos tu contraseña en texto plano: solo un hash seguro (Argon2id).'
              : 'Tu cuenta entra con Google y no guarda contraseña local.'}
          </p>
        </div>
      </div>
    </section>
  );
}
