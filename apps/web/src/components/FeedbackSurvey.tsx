import { Check, ExternalLink, MessageCircleHeart, X } from 'lucide-react';
import { useFeedbackSurvey } from '../lib/survey';
import { cn } from './ui';

/**
 * Aviso de encuesta de satisfacción en el tablero. Solo se renderiza cuando la
 * URL está configurada y se cumplen los umbrales; «Ahora no» aplica cooldown y
 * «Ya respondí» lo oculta de forma permanente en este dispositivo.
 */
export function FeedbackSurveyBanner({ className }: { className?: string }) {
  const survey = useFeedbackSurvey();
  if (!survey.visible) return null;

  return (
    <section
      className={cn('card relative p-4 pr-12 sm:p-5 sm:pr-12', className)}
      aria-label="Encuesta de satisfacción"
    >
      <button
        type="button"
        onClick={survey.dismiss}
        className="icon-btn absolute top-1.5 right-1.5 size-9"
        aria-label="Cerrar encuesta por ahora"
        title="Ahora no"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
      <div className="flex items-start gap-3">
        <span
          className="hidden size-10 shrink-0 items-center justify-center rounded-2xl bg-needs-soft text-needs-ink sm:flex"
          aria-hidden="true"
        >
          <MessageCircleHeart className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-extrabold text-ink sm:text-base">
            ¿Nos ayudas a mejorar AhorritosRD?
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted sm:text-[13px]">
            Ya llevas unos días usándola. Cuéntanos qué te sirve y qué cambiarías; toma unos 2
            minutos. No compartas datos financieros sensibles.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <a
              href={survey.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-primary btn-sm no-underline"
            >
              Responder encuesta
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
            <button type="button" onClick={survey.markAnswered} className="btn btn-ghost btn-sm">
              <Check className="size-3.5" aria-hidden="true" />
              Ya respondí
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
