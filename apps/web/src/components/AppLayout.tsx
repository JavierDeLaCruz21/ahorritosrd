import {
  ChartColumn,
  ChartPie,
  CloudOff,
  Home,
  LogOut,
  PiggyBank,
  Plus,
  ReceiptText,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { todayISO } from '../lib/format';
import { useSession, useLogout } from '../lib/queries';
import { recordSurveyVisitForUser } from '../lib/survey';
import { BrandFooter } from './BrandFooter';
import { ThemeToggle } from './ThemeToggle';
import { TransactionSheet, type TransactionInitial } from './TransactionSheet';
import { useToast } from './Toast';
import { cn, Spinner } from './ui';

// ── Marca ───────────────────────────────────────────────────────────────
export function BrandMark({ size = 34 }: { size?: number }) {
  const center = size / 2;
  const stroke = size * 0.14;
  const radius = center - stroke / 2 - 1;
  const circumference = 2 * Math.PI * radius;
  const gap = stroke * 0.9;
  const shares: { share: number; start: number; color: string }[] = [
    { share: 0.5, start: 0, color: '#2F6BFF' },
    { share: 0.3, start: 0.5, color: '#FF8A3D' },
    { share: 0.2, start: 0.8, color: '#12B76A' },
  ];
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width={size} height={size} rx={size * 0.28} fill="#101828" />
      {shares.map(({ share, start, color }) => {
        const length = circumference * share - gap;
        return (
          <circle
            key={color}
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${length} ${circumference - length}`}
            strokeDashoffset={-(circumference * start + gap / 2)}
            transform={`rotate(-90 ${center} ${center})`}
          />
        );
      })}
      <circle cx={center} cy={center} r={size * 0.045} fill="#F6F5F1" />
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark size={compact ? 30 : 34} />
      <span className="flex flex-col leading-none">
        <span className="text-[17px] font-extrabold tracking-tight text-ink">AhorritosRD</span>
        {!compact ? (
          <span className="mt-1 text-[10.5px] font-semibold tracking-wide text-muted uppercase">
            Tu sueldo en tres sobres
          </span>
        ) : null}
      </span>
    </span>
  );
}

// ── Navegación ──────────────────────────────────────────────────────────
interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

const PRIMARY_NAV: NavItem[] = [
  { to: '/', label: 'Inicio', icon: Home, end: true },
  { to: '/movimientos', label: 'Movimientos', icon: ReceiptText },
  { to: '/presupuesto', label: 'Presupuesto', icon: ChartPie },
  { to: '/ahorro', label: 'Ahorro', icon: PiggyBank },
];

const SECONDARY_NAV: NavItem[] = [
  { to: '/reportes', label: 'Reportes', icon: ChartColumn },
  { to: '/ajustes', label: 'Ajustes', icon: Settings },
];

const ALL_NAV = [...PRIMARY_NAV, ...SECONDARY_NAV];

// ── Contexto para abrir el formulario rápido de movimiento ──────────────
interface QuickAddContextValue {
  openCreate: (initial?: TransactionInitial) => void;
}

const QuickAddContext = createContext<QuickAddContextValue | null>(null);

export function useQuickAdd(): QuickAddContextValue {
  const ctx = useContext(QuickAddContext);
  if (!ctx) throw new Error('useQuickAdd debe usarse dentro de <AppLayout>');
  return ctx;
}

// ── Estado de conexión ──────────────────────────────────────────────────
function useOnline(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);
  return online;
}

// ── Layout principal ────────────────────────────────────────────────────
export function AppLayout() {
  const navigate = useNavigate();
  const toast = useToast();
  const session = useSession();
  const logout = useLogout();
  const location = useLocation();
  const online = useOnline();

  const [txOpen, setTxOpen] = useState(false);
  const [txInitial, setTxInitial] = useState<TransactionInitial | undefined>(undefined);

  const openCreate = useCallback((initial?: TransactionInitial) => {
    setTxInitial(initial);
    setTxOpen(true);
  }, []);

  // Al cambiar de página volvemos arriba (el scroll es por ventana).
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [location.pathname]);

  const quickAdd = useMemo<QuickAddContextValue>(() => ({ openCreate }), [openCreate]);

  const user = session.data?.user;
  const userId = user?.id;

  // Cuenta un día distinto de uso para la elegibilidad de la encuesta de satisfacción.
  useEffect(() => {
    if (userId) recordSurveyVisitForUser(userId, todayISO());
  }, [userId]);

  async function handleLogout() {
    try {
      await logout.mutateAsync();
    } finally {
      toast('Cerraste sesión. ¡Hasta pronto!', { tone: 'info' });
      navigate('/login', { replace: true });
    }
  }

  return (
    <QuickAddContext.Provider value={quickAdd}>
      <div className="min-h-dvh">
        {/* ── Barra lateral (escritorio) ── */}
        <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-line bg-surface px-4 py-6 lg:flex">
          <div className="px-2">
            <BrandLockup />
          </div>

          <button
            type="button"
            onClick={() => openCreate()}
            className="btn btn-primary btn-lg mt-7 w-full"
          >
            <Plus className="size-[18px]" aria-hidden="true" />
            Nuevo movimiento
          </button>

          <nav className="mt-6 flex flex-1 flex-col gap-1" aria-label="Navegación principal">
            {ALL_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm font-semibold transition',
                    isActive
                      ? 'bg-ink text-canvas shadow-card'
                      : 'text-ink-soft hover:bg-surface-2 hover:text-ink',
                  )
                }
              >
                <item.icon className="size-[19px]" aria-hidden="true" />
                {item.label}
              </NavLink>
            ))}
          </nav>

          <ThemeToggle showLabel className="mt-4" />

          <div className="mt-2 rounded-2xl border border-line bg-canvas p-3">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-needs-soft text-sm font-extrabold text-needs-ink">
                {(user?.name ?? 'A').trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold text-ink">{user?.name ?? 'Tu cuenta'}</p>
                <p className="truncate text-xs text-muted">{user?.email ?? ''}</p>
              </div>
              <button
                type="button"
                className="icon-btn size-9"
                onClick={() => void handleLogout()}
                disabled={logout.isPending}
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
              >
                {logout.isPending ? (
                  <Spinner className="size-4" />
                ) : (
                  <LogOut className="size-[18px]" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
        </aside>

        {/* ── Cabecera móvil ── */}
        <header className="sticky top-0 z-40 flex items-center justify-between border-b border-line/70 bg-canvas/85 px-4 py-2.5 backdrop-blur-md lg:hidden">
          <NavLink to="/" aria-label="Ir al inicio">
            <BrandLockup compact />
          </NavLink>
          <div className="flex items-center gap-0.5">
            {SECONDARY_NAV.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={item.label}
                title={item.label}
                className={({ isActive }) => cn('icon-btn', isActive && 'bg-surface-2 text-ink')}
              >
                <item.icon className="size-[19px]" aria-hidden="true" />
              </NavLink>
            ))}
            <ThemeToggle />
          </div>
        </header>

        {!online ? (
          <div className="flex items-center justify-center gap-2 bg-warning-soft px-4 py-2 text-center text-xs font-semibold text-warning-ink">
            <CloudOff className="size-4 shrink-0" aria-hidden="true" />
            Sin conexión: puedes seguir viendo la app, pero necesitas internet para guardar cambios.
          </div>
        ) : null}

        {/* ── Contenido ── */}
        <div className="flex min-h-dvh flex-col lg:pl-64">
          <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-5 pb-10 sm:px-6 lg:px-10 lg:pt-8">
            <Outlet />
          </main>
          <BrandFooter
            className="mx-auto w-full max-w-6xl px-4 pb-28 sm:px-6 lg:px-10 lg:pb-10"
            autoShowRelease
          />
        </div>

        {/* ── Navegación inferior (móvil) ── */}
        <nav
          className="safe-bottom fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 items-end border-t border-line bg-surface/95 px-1 pt-1.5 backdrop-blur-md lg:hidden"
          aria-label="Navegación principal"
        >
          {PRIMARY_NAV.slice(0, 2).map((item) => (
            <MobileTab key={item.to} item={item} />
          ))}
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => openCreate()}
              aria-label="Nuevo movimiento"
              className="-mt-7 flex size-14 items-center justify-center rounded-full border-4 border-canvas bg-primary text-on-primary shadow-pop transition active:scale-95"
            >
              <Plus className="size-6" strokeWidth={2.6} aria-hidden="true" />
            </button>
          </div>
          {PRIMARY_NAV.slice(2).map((item) => (
            <MobileTab key={item.to} item={item} />
          ))}
        </nav>

        <TransactionSheet open={txOpen} onClose={() => setTxOpen(false)} initial={txInitial} />
      </div>
    </QuickAddContext.Provider>
  );
}

function MobileTab({ item }: { item: NavItem }) {
  return (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) =>
        cn(
          'flex flex-col items-center gap-0.5 rounded-xl px-1 pt-1 pb-1.5 text-[10.5px] font-semibold transition',
          isActive ? 'text-ink' : 'text-muted hover:text-ink-soft',
        )
      }
    >
      {({ isActive }) => (
        <>
          <span
            className={cn(
              'flex h-6 w-11 items-center justify-center rounded-full transition',
              isActive && 'bg-needs-soft text-needs-ink',
            )}
          >
            <item.icon className="size-[19px]" aria-hidden="true" />
          </span>
          {item.label}
        </>
      )}
    </NavLink>
  );
}

/** Contenedor simple para páginas que no usan el layout (login, onboarding). */
export function PlainScreen({ children }: { children: ReactNode }) {
  return <div className="min-h-dvh bg-canvas">{children}</div>;
}
