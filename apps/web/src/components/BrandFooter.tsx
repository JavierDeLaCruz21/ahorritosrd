import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ACTIVE_SOCIAL_LINKS, DEVELOPER_NAME, type SocialNetwork } from '../lib/brand';
import { LATEST_RELEASE, shouldAutoShowRelease } from '../lib/releases';
import { ReleaseNotes } from './ReleaseNotes';
import { cn } from './ui';

function SocialIcon({ network }: { network: SocialNetwork }) {
  if (network === 'whatsapp') {
    return (
      <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
        <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.347-.347.52-.52.174-.174.232-.298.347-.497.116-.198.058-.371-.014-.52-.072-.149-.653-1.574-.896-2.155-.236-.566-.476-.49-.653-.499-.169-.008-.362-.01-.555-.01-.193 0-.507.072-.772.372-.265.298-1.01.987-1.01 2.406 0 1.42 1.033 2.79 1.178 2.988.145.198 2.035 3.11 4.93 4.362.689.298 1.227.476 1.647.61.692.22 1.322.189 1.82.115.556-.083 1.71-.699 1.95-1.374.24-.675.24-1.253.168-1.374-.072-.122-.265-.196-.562-.345zM12.05 21.785h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884zm8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="currentColor" aria-hidden="true">
      <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
    </svg>
  );
}

/**
 * Pie de página con la marca de agua de desarrollo (JavxDev). Muestra el acceso
 * a las novedades de la versión y los botones de WhatsApp e Instagram. Con
 * `autoShowRelease` (activo por defecto) abre el cartel de novedades una vez por
 * edición (versión + contenido) y dispositivo.
 */
export function BrandFooter({
  className,
  autoShowRelease = true,
}: {
  className?: string;
  autoShowRelease?: boolean;
}) {
  const year = new Date().getFullYear();
  const [releaseOpen, setReleaseOpen] = useState(false);

  useEffect(() => {
    if (!autoShowRelease || !shouldAutoShowRelease()) return;
    const timer = window.setTimeout(() => {
      if (shouldAutoShowRelease()) setReleaseOpen(true);
    }, 550);
    return () => window.clearTimeout(timer);
  }, [autoShowRelease]);

  return (
    <footer
      aria-label="Créditos de desarrollo"
      className={cn('border-t border-line/70 pt-5', className)}
    >
      <div className="flex flex-col items-center justify-between gap-3 text-center sm:flex-row sm:text-left">
        <p className="text-[11px] leading-relaxed text-muted">
          Desarrollado por <span className="font-bold text-ink-soft">{DEVELOPER_NAME}</span>{' '}
          <span aria-hidden="true" className="text-line-strong">
            ·
          </span>{' '}
          © {year} {DEVELOPER_NAME}. Todos los derechos reservados.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-end">
          <button
            type="button"
            onClick={() => setReleaseOpen(true)}
            aria-label={`Ver novedades de la versión ${LATEST_RELEASE.version}`}
            title={`Novedades de la versión ${LATEST_RELEASE.version}`}
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1.5 text-[11px] font-bold text-ink-soft transition hover:border-line-strong hover:bg-surface-2 hover:text-ink"
          >
            <Sparkles className="size-3.5 text-needs" aria-hidden="true" />
            <span>v{LATEST_RELEASE.version}</span>
            <span className="font-semibold text-muted">· Novedades</span>
          </button>

          {ACTIVE_SOCIAL_LINKS.length > 0 ? (
            <ul className="flex items-center gap-1.5" aria-label="Redes sociales de JavxDev">
              {ACTIVE_SOCIAL_LINKS.map((link) => (
                <li key={link.network}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={link.label}
                    title={link.label}
                    className="flex size-8 items-center justify-center rounded-full border border-line bg-surface text-ink-soft transition hover:border-line-strong hover:bg-surface-2 hover:text-ink"
                  >
                    <SocialIcon network={link.network} />
                  </a>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </div>

      <ReleaseNotes open={releaseOpen} onClose={() => setReleaseOpen(false)} />
    </footer>
  );
}
