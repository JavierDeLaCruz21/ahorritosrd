import { Suspense, lazy } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { FullScreenLoader } from './components/ui';
import { useSession } from './lib/queries';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';

// Las pantallas internas se cargan bajo demanda: el login pesa poco y el resto
// se descarga mientras la persona escribe sus credenciales.
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage').then((module) => ({ default: module.DashboardPage })),
);
const TransactionsPage = lazy(() =>
  import('./pages/TransactionsPage').then((module) => ({ default: module.TransactionsPage })),
);
const BudgetPage = lazy(() =>
  import('./pages/BudgetPage').then((module) => ({ default: module.BudgetPage })),
);
const SavingsPage = lazy(() =>
  import('./pages/SavingsPage').then((module) => ({ default: module.SavingsPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((module) => ({ default: module.ReportsPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((module) => ({ default: module.SettingsPage })),
);
const OnboardingPage = lazy(() =>
  import('./pages/OnboardingPage').then((module) => ({ default: module.OnboardingPage })),
);

function SessionErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-canvas px-4 text-center">
      <p className="max-w-sm text-sm text-muted">
        No pudimos comprobar tu sesión. Revisa tu conexión e intenta de nuevo.
      </p>
      <button type="button" className="btn btn-secondary" onClick={onRetry}>
        Reintentar
      </button>
    </div>
  );
}

/** Rutas privadas: exige sesión y onboarding completo. */
function RequireAuth() {
  const session = useSession();
  const location = useLocation();

  if (session.isLoading) return <FullScreenLoader label="Cargando tu sesión…" />;
  if (session.isError) return <SessionErrorScreen onRetry={() => void session.refetch()} />;
  if (!session.data) {
    const from = `${location.pathname}${location.search}`;
    return <Navigate to="/login" replace state={{ from: from === '/' ? undefined : from }} />;
  }
  if (!session.data.profile.onboardingCompleted) {
    return <Navigate to="/onboarding" replace />;
  }
  return <Outlet />;
}

/** Onboarding: solo para sesiones sin completar. */
function OnboardingGate() {
  const session = useSession();

  if (session.isLoading) return <FullScreenLoader label="Cargando tu cuenta…" />;
  if (session.isError) return <SessionErrorScreen onRetry={() => void session.refetch()} />;
  if (!session.data) return <Navigate to="/login" replace />;
  if (session.data.profile.onboardingCompleted) return <Navigate to="/" replace />;
  return <OnboardingPage />;
}

/** Login y registro: si ya hay sesión, llevamos a la app. */
function PublicOnly() {
  const session = useSession();

  if (session.isLoading) return <FullScreenLoader label="Cargando…" />;
  if (session.data) {
    return <Navigate to={session.data.profile.onboardingCompleted ? '/' : '/onboarding'} replace />;
  }
  return <LoginPage />;
}

export function App() {
  return (
    <Suspense fallback={<FullScreenLoader label="Cargando…" />}>
      <Routes>
        <Route path="/login" element={<PublicOnly />} />
        <Route path="/onboarding" element={<OnboardingGate />} />

        <Route element={<RequireAuth />}>
          <Route element={<AppLayout />}>
            <Route index element={<DashboardPage />} />
            <Route path="movimientos" element={<TransactionsPage />} />
            <Route path="presupuesto" element={<BudgetPage />} />
            <Route path="ahorro" element={<SavingsPage />} />
            <Route path="reportes" element={<ReportsPage />} />
            <Route path="ajustes" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Suspense>
  );
}
