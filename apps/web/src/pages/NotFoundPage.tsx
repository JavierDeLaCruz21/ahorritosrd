import { ArrowRight, Compass } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandMark } from '../components/AppLayout';
import { BrandFooter } from '../components/BrandFooter';
import { useSession } from '../lib/queries';

export function NotFoundPage() {
  const session = useSession();
  const target = session.data ? '/' : '/login';
  const label = session.data ? 'Volver al inicio' : 'Ir a iniciar sesión';

  return (
    <div className="relative flex min-h-dvh flex-col items-center overflow-hidden bg-canvas px-4 py-10 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[-12rem] left-1/2 size-[28rem] -translate-x-1/2 rounded-full opacity-40 blur-3xl"
        style={{ background: 'radial-gradient(circle, #2F6BFF 0%, transparent 68%)' }}
      />
      <div className="relative flex w-full flex-1 flex-col items-center justify-center">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center justify-center gap-2.5">
            <BrandMark size={36} />
            <span className="text-lg font-extrabold tracking-tight text-ink">AhorritosRD</span>
          </div>

          <div className="card p-7 sm:p-9">
            <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-surface-2 text-ink-soft">
              <Compass className="size-7" aria-hidden="true" />
            </span>
            <p className="mt-5 text-6xl leading-none font-extrabold tracking-tighter text-ink tabular">
              404
            </p>
            <h1 className="mt-3 text-xl font-extrabold tracking-tight text-ink">
              Esta página no está en tus sobres
            </h1>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
              La dirección que abriste no existe o cambió de lugar. Vuelve al tablero para seguir
              cuidando tus tres sobres.
            </p>
            <Link to={target} className="btn btn-primary btn-lg mt-6">
              {label}
              <ArrowRight className="size-[18px]" aria-hidden="true" />
            </Link>
          </div>

          <p className="mt-5 text-xs text-muted">
            Si llegaste aquí desde un enlace antiguo, avísanos. Hecho con cariño para RD.
          </p>
        </div>
      </div>
      <BrandFooter className="relative mt-8 w-full max-w-md" />
    </div>
  );
}
