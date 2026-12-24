import { LATEST_RELEASE, markReleaseSeen } from '../lib/releases';
import { ReleaseShowcase } from './ReleaseShowcase';
import { Button, Modal } from './ui';

/**
 * Cartel visual de novedades de la versión. Incluye una marca de agua grande con
 * el número de versión y las mejoras principales. Al cerrarlo se recuerda la
 * versión vista en `localStorage` para no repetirlo en cada apertura.
 */
export function ReleaseNotes({ open, onClose }: { open: boolean; onClose: () => void }) {
  function handleClose() {
    markReleaseSeen();
    onClose();
  }

  return (
    <Modal
      open={open}
      onClose={handleClose}
      size="md"
      title={
        <span className="inline-flex flex-wrap items-center gap-2">
          Novedades de AhorritosRD
          <span className="rounded-full bg-needs-soft px-2 py-0.5 text-[11px] font-extrabold text-needs-ink">
            v{LATEST_RELEASE.version}
          </span>
        </span>
      }
      description="Esto es lo nuevo que ya puedes usar."
      footer={<Button onClick={handleClose}>Entendido</Button>}
    >
      <ReleaseShowcase
        release={LATEST_RELEASE}
        note={
          <p>
            Este aviso se muestra una vez por versión en cada dispositivo, y vuelve a abrirse si
            corregimos o ampliamos las novedades. También puedes reabrirlo desde el botón «v
            {LATEST_RELEASE.version} · Novedades» del pie de página.
          </p>
        }
      />
    </Modal>
  );
}
