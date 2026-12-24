import { MessageCircleHeart, PiggyBank, ShieldCheck, Sparkles } from 'lucide-react';
import { FEEDBACK_SURVEY_URL } from '../lib/brand';
import { LATEST_RELEASE, markReleaseSeen, type ReleaseHighlightIcon } from '../lib/releases';
import { Button, Modal, cn } from './ui';

const HIGHLIGHT_ICON: Record<ReleaseHighlightIcon, typeof ShieldCheck> = {
  shield: ShieldCheck,
  piggy: PiggyBank,
  heart: MessageCircleHeart,
};

const HIGHLIGHT_STYLE: Record<ReleaseHighlightIcon, string> = {
  shield: 'bg-needs-soft text-needs-ink',
  piggy: 'bg-savings-soft text-savings-ink',
  heart: 'bg-wants-soft text-wants-ink',
};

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

  const highlights = LATEST_RELEASE.highlights.filter(
    (item) => !item.requiresSurveyUrl || FEEDBACK_SURVEY_URL.length > 0,
  );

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
      <div className="relative overflow-hidden rounded-2xl border border-line bg-[#101828] p-5 text-white sm:p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-10 size-48 rounded-full opacity-45 blur-3xl"
          style={{ background: 'radial-gradient(circle, #2F6BFF 0%, transparent 68%)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-20 -left-12 size-48 rounded-full opacity-35 blur-3xl"
          style={{ background: 'radial-gradient(circle, #12B76A 0%, transparent 68%)' }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 -right-10 size-36 rounded-full opacity-25 blur-3xl"
          style={{ background: 'radial-gradient(circle, #FF8A3D 0%, transparent 68%)' }}
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-1 -bottom-8 text-[7.5rem] leading-none font-extrabold tracking-tighter text-white/[0.09] select-none sm:-bottom-9 sm:text-[8.5rem]"
        >
          {LATEST_RELEASE.version}
        </span>
        <div className="relative max-w-[86%] sm:max-w-[80%]">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold tracking-[0.14em] text-[#9DB8FF] uppercase">
            <Sparkles className="size-3" aria-hidden="true" />
            Versión {LATEST_RELEASE.version}
          </span>
          <p className="mt-4 text-xl leading-tight font-extrabold tracking-tight sm:text-2xl">
            {LATEST_RELEASE.name}
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-white/65">{LATEST_RELEASE.summary}</p>
        </div>
      </div>

      <ul className="mt-4 space-y-2.5">
        {highlights.map((item) => {
          const Icon = HIGHLIGHT_ICON[item.icon];
          return (
            <li
              key={item.title}
              className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-3.5"
            >
              <span
                className={cn(
                  'flex size-10 shrink-0 items-center justify-center rounded-xl',
                  HIGHLIGHT_STYLE[item.icon],
                )}
                aria-hidden="true"
              >
                <Icon className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-ink">{item.title}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{item.description}</p>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="mt-4 text-[11px] leading-relaxed text-muted">
        Este aviso se muestra una vez por versión en cada dispositivo. Puedes volver a abrirlo desde
        el botón «v{LATEST_RELEASE.version} · Novedades» del pie de página.
      </p>
    </Modal>
  );
}
