import { MessageCircleHeart, PiggyBank, ShieldCheck, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { FEEDBACK_SURVEY_URL } from '../lib/brand';
import {
  filterReleaseHighlights,
  formatReleaseVersion,
  type AppRelease,
  type ReleaseHighlightIcon,
} from '../lib/releases';
import { cn } from './ui';

const HIGHLIGHT_ICON: Record<ReleaseHighlightIcon, typeof ShieldCheck> = {
  shield: ShieldCheck,
  piggy: PiggyBank,
  heart: MessageCircleHeart,
  sparkles: Sparkles,
};

const HIGHLIGHT_STYLE: Record<ReleaseHighlightIcon, string> = {
  shield: 'bg-needs-soft text-needs-ink',
  piggy: 'bg-savings-soft text-savings-ink',
  heart: 'bg-wants-soft text-wants-ink',
  sparkles: 'bg-info-soft text-info-ink',
};

/**
 * Contenido visual compartido por el cartel de novedades del login y el aviso
 * de actualización de la PWA: portada con marca de agua de la versión y lista
 * de funciones nuevas. Si se indica `fromVersion`, muestra el salto de versión.
 */
export function ReleaseShowcase({
  release,
  fromVersion,
  note,
}: {
  release: AppRelease;
  fromVersion?: string;
  note?: ReactNode;
}) {
  const version = formatReleaseVersion(release.version);
  const highlights = filterReleaseHighlights(release, FEEDBACK_SURVEY_URL.length > 0);
  const badge =
    fromVersion !== undefined
      ? `Actualización v${formatReleaseVersion(fromVersion)} → v${version}`
      : `Versión ${version}`;

  return (
    <>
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
          {version}
        </span>
        <div className="relative max-w-[86%] sm:max-w-[80%]">
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[10px] font-bold tracking-[0.14em] text-[#9DB8FF] uppercase">
            <Sparkles className="size-3 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{badge}</span>
          </span>
          <p className="mt-4 text-xl leading-tight font-extrabold tracking-tight sm:text-2xl">
            {release.name}
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-white/65">{release.summary}</p>
        </div>
      </div>

      {highlights.length > 0 ? (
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
      ) : null}

      {note ? <div className="mt-4 text-[11px] leading-relaxed text-muted">{note}</div> : null}
    </>
  );
}
