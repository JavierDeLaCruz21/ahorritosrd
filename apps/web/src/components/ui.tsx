import { addMonthsToMonthKey } from '@ahorritosrd/shared';
import {
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Info,
  Lightbulb,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
  X,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
} from 'react';
import { twMerge } from 'tailwind-merge';
import { monthTitle } from '../lib/format';

/** Une clases y resuelve conflictos de Tailwind (la última clase gana: `h-2` + `h-1` → `h-1`). */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return twMerge(parts.filter(Boolean).join(' '));
}

// ── Carga ───────────────────────────────────────────────────────────────
export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn('animate-spin', className ?? 'size-5')} aria-hidden="true" />;
}

export function FullScreenLoader({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas text-muted">
      <Spinner className="size-7 text-needs" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div className={cn('animate-pulse rounded-2xl bg-surface-2', className)} aria-hidden="true" />
  );
}

export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5" aria-label="Cargando…" role="status">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="card-2 flex items-center gap-3 p-3.5">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-1/3 rounded-full" />
            <Skeleton className="h-3 w-1/2 rounded-full" />
          </div>
          <Skeleton className="h-4 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

// ── Botones ─────────────────────────────────────────────────────────────
type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: LucideIcon;
  block?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
  'danger-soft': 'btn-danger-soft',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon: Icon,
  block = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        'btn',
        VARIANT_CLASS[variant],
        size === 'sm' && 'btn-sm',
        size === 'lg' && 'btn-lg',
        block && 'w-full',
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? (
        <Spinner className="size-4" />
      ) : Icon ? (
        <Icon className={size === 'sm' ? 'size-4' : 'size-[18px]'} aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
}

// ── Modal / hoja inferior ───────────────────────────────────────────────
const MODAL_WIDTH = {
  sm: 'sm:max-w-sm',
  md: 'sm:max-w-lg',
  lg: 'sm:max-w-2xl',
} as const;

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: keyof typeof MODAL_WIDTH;
  closeOnBackdrop?: boolean;
  hideClose?: boolean;
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  closeOnBackdrop = true,
  hideClose = false,
}: ModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
    >
      <button
        type="button"
        aria-label="Cerrar"
        tabIndex={-1}
        onClick={() => {
          if (closeOnBackdrop) onClose();
        }}
        className="animate-fade-in absolute inset-0 cursor-default bg-[color:var(--overlay)] backdrop-blur-[3px]"
      />
      <div
        className={cn(
          'animate-rise relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-line bg-surface shadow-pop sm:rounded-3xl',
          MODAL_WIDTH[size],
        )}
      >
        {title ? (
          <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-1 sm:px-6 sm:pt-6">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-bold tracking-tight text-ink">
                {title}
              </h2>
              {description ? <p className="mt-1 text-sm text-muted">{description}</p> : null}
            </div>
            {!hideClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar"
                className="icon-btn -mt-1.5 -mr-2 size-9"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6">{children}</div>
        {footer ? (
          <div className="flex flex-col-reverse gap-2 border-t border-line bg-surface px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-6">
            {footer}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  tone = 'danger',
  loading = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      closeOnBackdrop={!loading}
      hideClose={loading}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            loading={loading}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-ink-soft">{description}</div>
    </Modal>
  );
}

// ── Estados vacíos / error ──────────────────────────────────────────────
export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
      <div className="mb-4 flex size-14 items-center justify-center rounded-2xl bg-surface-2 text-muted">
        <Icon className="size-6" aria-hidden="true" />
      </div>
      <h3 className="text-[15px] font-bold text-ink">{title}</h3>
      {description ? (
        <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted">{description}</p>
      ) : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  message = 'No pudimos cargar la información.',
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-10 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-danger-soft text-danger-ink">
        <TriangleAlert className="size-5" aria-hidden="true" />
      </div>
      <p className="max-w-sm text-sm font-medium text-ink">{message}</p>
      {onRetry ? (
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={onRetry}>
          Reintentar
        </Button>
      ) : null}
    </div>
  );
}

// ── Controles ───────────────────────────────────────────────────────────
export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className,
  size = 'md',
}: {
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('inline-flex rounded-full bg-surface-2 p-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value;
        const Icon = option.icon;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cn(
              'inline-flex flex-1 items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition',
              size === 'sm' ? 'px-3 py-1 text-xs' : 'px-3.5 py-1.5 text-[13px]',
              active ? 'bg-surface text-ink shadow-card' : 'text-muted hover:text-ink-soft',
            )}
          >
            {Icon ? <Icon className="size-4" aria-hidden="true" /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Barra de progreso redondeada. `value` es una fracción (1 = 100 %); se limita a [0, 1]. */
export function ProgressBar({
  value,
  color = 'var(--needs)',
  className,
  trackClassName,
  label,
}: {
  value: number;
  color?: string;
  className?: string;
  trackClassName?: string;
  label?: string;
}) {
  const clamped = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return (
    <div
      role={label ? 'progressbar' : undefined}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className={cn(
        'h-2 w-full overflow-hidden rounded-full bg-surface-2',
        trackClassName,
        className,
      )}
    >
      <div
        className="h-full rounded-full transition-[width] duration-500 ease-out"
        style={{ width: `${clamped * 100}%`, backgroundColor: color }}
      />
    </div>
  );
}

export interface MoneyInputProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'size'
> {
  value: string;
  onValueChange: (value: string) => void;
  size?: 'md' | 'lg' | 'hero';
  invalid?: boolean;
}

/**
 * Campo de monto en pesos. Mantiene el texto tal cual lo escribe la persona y
 * se convierte a centavos con `parseAmountToCents` al enviar.
 */
export function MoneyInput({
  value,
  onValueChange,
  size = 'md',
  invalid = false,
  className,
  placeholder = '0',
  ...rest
}: MoneyInputProps) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 font-bold text-muted select-none',
          size === 'hero' ? 'text-xl' : size === 'lg' ? 'text-base' : 'text-sm',
        )}
      >
        RD$
      </span>
      <input
        {...rest}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        aria-invalid={invalid || undefined}
        onChange={(event) => onValueChange(event.target.value.replace(/[^\d.,\s]/g, ''))}
        className={cn(
          'field tabular font-semibold',
          size === 'md' && 'pl-12',
          size === 'lg' && 'pl-12 text-lg',
          size === 'hero' && 'rounded-2xl py-3 pl-14 text-3xl font-bold tracking-tight',
          className,
        )}
      />
    </div>
  );
}

export function MonthNav({
  month,
  onChange,
  canGoNext = true,
  currentMonth,
}: {
  month: string;
  onChange: (month: string) => void;
  canGoNext?: boolean;
  currentMonth?: string;
}) {
  const isCurrent = currentMonth !== undefined && month === currentMonth;
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        className="icon-btn border border-line bg-surface"
        aria-label="Mes anterior"
        onClick={() => onChange(addMonthsToMonthKey(month, -1))}
      >
        <ChevronLeft className="size-5" aria-hidden="true" />
      </button>
      <span
        className="min-w-[8.5rem] text-center text-sm font-bold text-ink tabular"
        aria-live="polite"
      >
        {monthTitle(month)}
      </span>
      <button
        type="button"
        className="icon-btn border border-line bg-surface"
        aria-label="Mes siguiente"
        disabled={!canGoNext}
        onClick={() => onChange(addMonthsToMonthKey(month, 1))}
      >
        <ChevronRight className="size-5" aria-hidden="true" />
      </button>
      {currentMonth && !isCurrent ? (
        <button
          type="button"
          className="btn btn-ghost btn-sm ml-1 hidden sm:inline-flex"
          onClick={() => onChange(currentMonth)}
        >
          Hoy
        </button>
      ) : null}
    </div>
  );
}

// ── Avisos ──────────────────────────────────────────────────────────────
export type CalloutTone = 'info' | 'success' | 'warning' | 'danger' | 'neutral';

const CALLOUT_STYLES: Record<CalloutTone, { box: string; icon: string; Icon: LucideIcon }> = {
  info: { box: 'bg-info-soft text-info-ink', icon: 'text-info', Icon: Info },
  success: { box: 'bg-savings-soft text-savings-ink', icon: 'text-savings', Icon: CircleCheck },
  warning: { box: 'bg-warning-soft text-warning-ink', icon: 'text-warning', Icon: TriangleAlert },
  danger: { box: 'bg-danger-soft text-danger-ink', icon: 'text-danger', Icon: CircleAlert },
  neutral: { box: 'bg-surface-2 text-ink-soft', icon: 'text-muted', Icon: Lightbulb },
};

export function Callout({
  tone = 'info',
  icon,
  children,
  className,
}: {
  tone?: CalloutTone;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  const style = CALLOUT_STYLES[tone];
  const Icon = icon ?? style.Icon;
  return (
    <div className={cn('flex items-start gap-2.5 rounded-2xl p-3.5 text-sm', style.box, className)}>
      <Icon className={cn('mt-0.5 size-[18px] shrink-0', style.icon)} aria-hidden="true" />
      <div className="min-w-0 leading-relaxed">{children}</div>
    </div>
  );
}

export function InfoTip({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-2xl bg-surface-2 px-3.5 py-2.5 text-xs leading-relaxed text-muted">
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

// ── Encabezado de página ────────────────────────────────────────────────
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7">
      <div className="min-w-0">
        <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-[28px]">{title}</h1>
        {subtitle ? <p className="mt-1 text-sm text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
