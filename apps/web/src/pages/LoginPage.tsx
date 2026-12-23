import { BUCKETS, BUCKET_META, formatDop } from '@ahorritosrd/shared';
import { ArrowRight, Eye, EyeOff, Sparkles } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { BrandMark } from '../components/AppLayout';
import { ThemeToggle } from '../components/ThemeToggle';
import { useToast } from '../components/Toast';
import { Button, Callout, Spinner, cn } from '../components/ui';
import { errorMessage } from '../lib/api';
import { useAuthProviders, useLogin, useRegister, useSession } from '../lib/queries';
import { BUCKET_COLOR } from '../lib/status';

const DEMO_EMAIL = 'demo@ahorritosrd.app';
const DEMO_PASSWORD = 'demo1234';

const OAUTH_ERRORS: Record<string, string> = {
  google_cancelled: 'Cancelaste el inicio de sesión con Google.',
  google_state: 'La sesión de Google expiró o no es válida. Inténtalo de nuevo.',
  google_email_unverified: 'Tu correo de Google no está verificado.',
  google_conflict: 'Ese correo ya está vinculado a otra cuenta de Google.',
  google_unavailable: 'El inicio de sesión con Google no está disponible en este entorno.',
  google_failed: 'No pudimos completar el inicio de sesión con Google. Inténtalo de nuevo.',
};

function oauthErrorMessage(code: string | null): string | null {
  if (!code) return null;
  return OAUTH_ERRORS[code] ?? OAUTH_ERRORS.google_failed ?? null;
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.1A6.6 6.6 0 0 1 5.49 12c0-.73.13-1.43.35-2.09V7.07H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.93l2.85-2.22.81-.61Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15A10.96 10.96 0 0 0 12 1 11 11 0 0 0 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53Z"
      />
    </svg>
  );
}

type Mode = 'login' | 'register';

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const session = useSession();
  const providers = useAuthProviders();
  const loginMutation = useLogin();
  const registerMutation = useRegister();

  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [oauthError, setOauthError] = useState<string | null>(() =>
    oauthErrorMessage(new URLSearchParams(location.search).get('authError')),
  );
  const [demoLoading, setDemoLoading] = useState(false);

  const from = (location.state as { from?: string } | null)?.from ?? '/';
  const submitting = loginMutation.isPending || registerMutation.isPending;
  const googleEnabled = providers.data?.google === true;

  if (session.data) {
    return <Navigate to={session.data.profile.onboardingCompleted ? '/' : '/onboarding'} replace />;
  }

  function afterAuth(completed: boolean) {
    navigate(completed ? from : '/onboarding', { replace: true });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setOauthError(null);
    if (mode === 'register') {
      if (name.trim().length < 2) {
        setError('Escribe tu nombre.');
        return;
      }
      if (password.length < 8) {
        setError('La contraseña debe tener al menos 8 caracteres.');
        return;
      }
      if (password !== confirm) {
        setError('Las contraseñas no coinciden.');
        return;
      }
    }
    try {
      if (mode === 'login') {
        const result = await loginMutation.mutateAsync({ email: email.trim(), password });
        toast(`¡Hola de nuevo, ${result.user.name.split(' ')[0]}!`, { tone: 'success' });
        afterAuth(result.profile.onboardingCompleted);
      } else {
        const result = await registerMutation.mutateAsync({
          name: name.trim(),
          email: email.trim(),
          password,
        });
        toast('Cuenta creada. Vamos a organizar tu sueldo.', { tone: 'success' });
        afterAuth(result.profile.onboardingCompleted);
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function handleDemo() {
    setError(null);
    setOauthError(null);
    setDemoLoading(true);
    try {
      const result = await loginMutation.mutateAsync({
        email: DEMO_EMAIL,
        password: DEMO_PASSWORD,
      });
      toast('Entraste con la cuenta demo.', { tone: 'success' });
      afterAuth(result.profile.onboardingCompleted);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setDemoLoading(false);
    }
  }

  function startGoogle() {
    setOauthError(null);
    const params = new URLSearchParams();
    if (from && from !== '/') params.set('returnTo', from);
    const query = params.toString();
    window.location.assign(`/api/v1/auth/google${query ? `?${query}` : ''}`);
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError(null);
    setOauthError(null);
    setPassword('');
    setConfirm('');
  }

  return (
    <div className="min-h-dvh bg-canvas lg:grid lg:grid-cols-[1.05fr_1fr]">
      <ThemeToggle className="fixed top-4 right-4 z-20 border border-line bg-surface shadow-card" />

      {/* ── Panel de marca ── */}
      <aside className="relative hidden overflow-hidden bg-[#101828] p-10 text-white lg:flex lg:flex-col lg:justify-between xl:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-32 -right-24 size-[420px] rounded-full opacity-40 blur-3xl"
          style={{ background: 'radial-gradient(circle, #2F6BFF 0%, transparent 68%)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-40 -left-24 size-[460px] rounded-full opacity-30 blur-3xl"
          style={{ background: 'radial-gradient(circle, #12B76A 0%, transparent 68%)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/3 left-1/2 size-[300px] rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, #FF8A3D 0%, transparent 68%)' }}
        />

        <div className="relative">
          <div className="flex items-center gap-3">
            <BrandMark size={40} />
            <div className="leading-tight">
              <p className="text-xl font-extrabold tracking-tight">AhorritosRD</p>
              <p className="text-[11px] font-semibold tracking-wider text-white/55 uppercase">
                Tu sueldo en tres sobres
              </p>
            </div>
          </div>

          <div className="mt-16 max-w-md xl:mt-24">
            <h1 className="text-[40px] leading-[1.05] font-extrabold tracking-tight xl:text-[48px]">
              Cada quincena,
              <br />
              <span className="text-[#9DB8FF]">cada peso</span> en su lugar.
            </h1>
            <p className="mt-5 text-[15px] leading-relaxed text-white/70">
              La regla 50/30/20 aplicada al día a día de quienes viven solos en República
              Dominicana. Sin hojas de cálculo, sin culpa y en pesos dominicanos.
            </p>
          </div>
        </div>

        <div className="relative mt-10 max-w-md space-y-2.5">
          {BUCKETS.map((bucket) => {
            const meta = BUCKET_META[bucket];
            return (
              <div
                key={bucket}
                className="flex items-start gap-3.5 rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur-sm"
              >
                <span
                  className="mt-0.5 flex h-10 w-14 shrink-0 items-center justify-center rounded-xl text-[15px] font-extrabold"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${BUCKET_COLOR[bucket]} 22%, transparent)`,
                    color:
                      bucket === 'NEEDS' ? '#9DB8FF' : bucket === 'WANTS' ? '#FFC08F' : '#7CE3B0',
                  }}
                >
                  {meta.defaultPercent} %
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-bold">
                    {bucket === 'SAVINGS' ? 'Ahorro y deudas' : meta.label}
                  </p>
                  <p className="mt-0.5 text-[13px] leading-snug text-white/60">
                    {meta.description}
                  </p>
                </div>
              </div>
            );
          })}
          <p className="pt-3 text-xs text-white/45">
            Ejemplo con RD$ 52,000 netos al mes:{' '}
            <span className="font-semibold text-white/70">
              {formatDop(2_600_000, { decimals: 'never' })} ·{' '}
              {formatDop(1_560_000, { decimals: 'never' })} ·{' '}
              {formatDop(1_040_000, { decimals: 'never' })}
            </span>
          </p>
        </div>
      </aside>

      {/* ── Formulario ── */}
      <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-8 sm:px-8 lg:px-12">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <BrandMark size={34} />
            <span className="text-lg font-extrabold tracking-tight text-ink">AhorritosRD</span>
          </div>

          <div className="mb-6">
            <h2 className="text-[26px] leading-tight font-extrabold tracking-tight text-ink sm:text-3xl">
              {mode === 'login' ? 'Bienvenido de vuelta' : 'Crea tu cuenta gratis'}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              {mode === 'login'
                ? 'Entra para ver cómo van tus tres sobres este mes.'
                : 'En dos minutos sabrás exactamente cuánto puedes gastar y cuánto guardar.'}
            </p>
          </div>

          <div className="card p-5 sm:p-6">
            {oauthError ? (
              <Callout tone="danger" className="mb-4">
                {oauthError}
              </Callout>
            ) : null}

            {mode === 'login' ? (
              <button
                type="button"
                onClick={() => void handleDemo()}
                disabled={submitting || demoLoading}
                className="group flex w-full items-center gap-3 rounded-2xl border border-needs/30 bg-needs-soft/70 p-3.5 text-left transition hover:border-needs/60 disabled:opacity-60"
              >
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-needs shadow-card">
                  {demoLoading ? (
                    <Spinner className="size-5" />
                  ) : (
                    <Sparkles className="size-[18px]" aria-hidden="true" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-ink">
                    Probar con la cuenta demo
                  </span>
                  <span className="block text-xs text-muted">
                    Ana, RD$ 52,000 al mes, con 6 meses de ejemplo
                  </span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-needs transition group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </button>
            ) : null}

            <button
              type="button"
              onClick={startGoogle}
              disabled={!googleEnabled || submitting || demoLoading}
              className={cn(
                'flex w-full items-center justify-center gap-2.5 rounded-2xl border border-line-strong bg-surface px-4 py-3 text-sm font-bold text-ink transition hover:border-ink/30 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-55',
                mode === 'login' && 'mt-3',
              )}
            >
              <GoogleMark />
              Continuar con Google
            </button>
            {!providers.isLoading && !googleEnabled ? (
              <p className="mt-2 text-center text-[11px] leading-snug text-muted">
                Google no está disponible en este entorno.
              </p>
            ) : null}

            <div className="my-5 flex items-center gap-3 text-[11px] font-semibold tracking-wide text-muted uppercase">
              <span className="h-px flex-1 bg-line" />
              {mode === 'login' ? 'o entra con tu correo' : 'o con tu correo'}
              <span className="h-px flex-1 bg-line" />
            </div>

            <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4" noValidate>
              {mode === 'register' ? (
                <div>
                  <label className="label" htmlFor="auth-name">
                    Nombre
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    className="field"
                    value={name}
                    autoComplete="name"
                    maxLength={80}
                    placeholder="Ana Pérez"
                    onChange={(event) => setName(event.target.value)}
                    required
                  />
                </div>
              ) : null}

              <div>
                <label className="label" htmlFor="auth-email">
                  Correo electrónico
                </label>
                <input
                  id="auth-email"
                  type="email"
                  className="field"
                  value={email}
                  autoComplete="email"
                  inputMode="email"
                  placeholder="tu@correo.com"
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </div>

              <div>
                <label className="label" htmlFor="auth-password">
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    className="field pr-12"
                    value={password}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'register' ? 'Mínimo 8 caracteres' : 'Tu contraseña'}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute top-1/2 right-1.5 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-muted transition hover:bg-surface-2 hover:text-ink"
                  >
                    {showPassword ? (
                      <EyeOff className="size-[18px]" aria-hidden="true" />
                    ) : (
                      <Eye className="size-[18px]" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {mode === 'register' ? (
                <div>
                  <label className="label" htmlFor="auth-confirm">
                    Repite la contraseña
                  </label>
                  <input
                    id="auth-confirm"
                    type={showPassword ? 'text' : 'password'}
                    className="field"
                    value={confirm}
                    autoComplete="new-password"
                    placeholder="Escríbela otra vez"
                    onChange={(event) => setConfirm(event.target.value)}
                    required
                  />
                </div>
              ) : null}

              {error ? <Callout tone="danger">{error}</Callout> : null}

              <Button
                type="submit"
                size="lg"
                block
                loading={submitting}
                className={cn(mode === 'login' && 'mt-2')}
              >
                {mode === 'login' ? 'Iniciar sesión' : 'Crear mi cuenta'}
              </Button>
            </form>
          </div>

          <p className="mt-6 text-center text-sm text-muted">
            {mode === 'login' ? '¿No tienes cuenta?' : '¿Ya tienes cuenta?'}{' '}
            <button
              type="button"
              className="font-bold text-needs underline-offset-2 hover:underline"
              onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
            >
              {mode === 'login' ? 'Regístrate gratis' : 'Inicia sesión'}
            </button>
          </p>

          {mode === 'register' ? (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted">
              AhorritosRD es un proyecto de portafolio: tus datos se guardan de forma segura y
              puedes borrar tus movimientos cuando quieras.
            </p>
          ) : (
            <p className="mt-4 text-center text-xs leading-relaxed text-muted">
              Cuenta demo: <span className="font-semibold text-ink-soft">{DEMO_EMAIL}</span> ·{' '}
              <span className="font-semibold text-ink-soft">{DEMO_PASSWORD}</span>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
