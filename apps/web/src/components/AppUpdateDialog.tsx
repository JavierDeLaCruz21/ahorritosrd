import { RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { applyAppUpdate, deferAppUpdate, startAppUpdate, useAppUpdate } from '../lib/appUpdate';
import { CURRENT_APP_VERSION, formatReleaseVersion, type AppRelease } from '../lib/releases';
import { ReleaseShowcase } from './ReleaseShowcase';
import { useToast } from './Toast';
import { Button, Modal } from './ui';

/**
 * Aviso de actualización de la PWA.
 *
 * Las pestañas abiertas y las apps instaladas comprueban `/version.json`
 * periódicamente y al volver a primer plano. Si hay una versión nueva, muestran
 * las mejoras y un botón «Actualizar» que activa el service worker pendiente y
 * recarga la app. Si se elige «Más tarde», queda un aviso compacto con el botón.
 * El cartel de novedades del login sigue funcionando aparte (BrandFooter).
 */
export function AppUpdateDialog() {
  const snapshot = useAppUpdate();
  const toast = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    startAppUpdate();
  }, []);

  // No abrir el diálogo encima de otro (novedades, instalación, formularios...).
  // Cuando el otro se cierra, se presenta el aviso de actualización.
  useEffect(() => {
    if (snapshot.phase === 'idle') {
      setDialogOpen(false);
      return;
    }
    if (snapshot.phase === 'available' && snapshot.deferred) {
      setDialogOpen(false);
      return;
    }
    if (snapshot.phase !== 'available' || dialogOpen) return;

    const openIfFree = () => {
      if (document.querySelector('[role="dialog"]')) return false;
      setDialogOpen(true);
      return true;
    };
    if (openIfFree()) return;
    const timer = window.setInterval(openIfFree, 450);
    return () => window.clearInterval(timer);
  }, [snapshot.phase, snapshot.deferred, dialogOpen]);

  const latest: AppRelease | null = snapshot.latest;
  const updating = snapshot.phase === 'updating';

  function handleDefer() {
    if (updating) return;
    deferAppUpdate();
    setDialogOpen(false);
  }

  async function handleUpdate() {
    const error = await applyAppUpdate();
    if (error) toast(error, { tone: 'error' });
  }

  return (
    <>
      <Modal
        open={dialogOpen && snapshot.phase !== 'idle' && latest !== null}
        onClose={handleDefer}
        size="md"
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            Actualización disponible
            <span className="rounded-full bg-savings-soft px-2 py-0.5 text-[11px] font-extrabold text-savings-ink">
              Nueva versión
            </span>
          </span>
        }
        description="Ya está lista una versión nueva de AhorritosRD. Esto es lo que incluye:"
        closeOnBackdrop={!updating}
        hideClose={updating}
        footer={
          <>
            <Button variant="secondary" onClick={handleDefer} disabled={updating}>
              Más tarde
            </Button>
            <Button
              icon={RefreshCw}
              loading={updating}
              onClick={() => void handleUpdate()}
              aria-label="Actualizar AhorritosRD"
            >
              {updating ? 'Actualizando…' : snapshot.error ? 'Reintentar' : 'Actualizar'}
            </Button>
          </>
        }
      >
        {latest ? (
          <>
            <ReleaseShowcase release={latest} fromVersion={CURRENT_APP_VERSION} />
            {snapshot.error ? (
              <p
                role="alert"
                className="mt-4 rounded-2xl bg-danger-soft px-3.5 py-3 text-xs leading-relaxed font-semibold text-danger-ink"
              >
                {snapshot.error}
              </p>
            ) : (
              <p className="mt-4 text-[11px] leading-relaxed text-muted">
                Al pulsar «Actualizar» se recargará la app para aplicar los cambios. Si prefieres
                esperar, puedes seguir usando esta pantalla y actualizar después.
              </p>
            )}
          </>
        ) : null}
      </Modal>

      {snapshot.phase === 'available' && snapshot.deferred && latest ? (
        <div
          role="status"
          aria-live="polite"
          aria-label="Actualización disponible"
          className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] mx-auto flex max-w-lg flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3.5 py-2.5 shadow-pop"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-savings-soft text-savings-ink"
              aria-hidden="true"
            >
              <RefreshCw className="size-4" />
            </span>
            <p className="min-w-0 text-xs leading-snug font-bold text-ink">
              Nueva versión v{formatReleaseVersion(latest.version)} disponible
            </p>
          </div>
          <Button
            size="sm"
            icon={RefreshCw}
            loading={updating}
            className="shrink-0"
            onClick={() => void handleUpdate()}
            aria-label="Actualizar AhorritosRD"
          >
            {updating ? 'Actualizando…' : 'Actualizar'}
          </Button>
        </div>
      ) : null}
    </>
  );
}
