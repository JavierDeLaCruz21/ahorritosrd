import {
  AppWindow,
  Check,
  Copy,
  Download,
  EllipsisVertical,
  Plus,
  Share,
  Smartphone,
  SquareArrowOutUpRight,
  SquarePlus,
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
import { useLocation } from 'react-router-dom';
import {
  AUTO_PROMPT_DELAY_MS,
  buildChromeIntentUrl,
  markInstallPromptDismissed,
  promptInstall,
  shouldAutoShowInstallPrompt,
  usePwaInstall,
} from '../lib/pwa';
import { useToast } from './Toast';
import { Button, Modal } from './ui';

interface InstallPromptContextValue {
  openInstallGuide: () => void;
}

const InstallPromptContext = createContext<InstallPromptContextValue | null>(null);

export function useInstallGuide(): InstallPromptContextValue {
  const ctx = useContext(InstallPromptContext);
  if (!ctx) throw new Error('useInstallGuide debe usarse dentro de <InstallPromptProvider>');
  return ctx;
}

/**
 * Pregunta de instalación de la PWA. Se muestra sola una vez cada 7 días en
 * móvil/tablet (y puede reabrirse desde Ajustes o desde el login).
 */
export function InstallPromptProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { installed, isMobile } = usePwaInstall();
  const { pathname } = useLocation();

  const openInstallGuide = useCallback(() => setOpen(true), []);
  const closeDialog = useCallback((dismissed = true) => {
    if (dismissed) markInstallPromptDismissed();
    setOpen(false);
  }, []);

  // Auto-pregunta en móvil/tablet, sin interrumpir si la persona está escribiendo.
  useEffect(() => {
    if (installed || !isMobile || open || !shouldAutoShowInstallPrompt()) return;
    const timer = window.setTimeout(() => {
      const active = document.activeElement;
      const isTyping =
        active instanceof HTMLElement &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.tagName === 'SELECT' ||
          active.isContentEditable);
      if (isTyping) return;
      // No tapar el cartel de novedades ni otro diálogo abierto.
      if (document.querySelector('[role="dialog"]')) return;
      setOpen(true);
    }, AUTO_PROMPT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [installed, isMobile, open, pathname]);

  const value = useMemo<InstallPromptContextValue>(
    () => ({ openInstallGuide }),
    [openInstallGuide],
  );

  return (
    <InstallPromptContext.Provider value={value}>
      {children}
      <InstallPromptDialog open={open} onClose={closeDialog} />
    </InstallPromptContext.Provider>
  );
}

function StepRow({
  index,
  icon: Icon,
  title,
  detail,
}: {
  index: number;
  icon: LucideIcon;
  title: string;
  detail: string;
}) {
  return (
    <li className="flex items-start gap-3 rounded-2xl bg-surface-2 p-3.5">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-ink shadow-card">
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-ink">
          <span className="text-muted">{index}.</span> {title}
        </p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">{detail}</p>
      </div>
    </li>
  );
}

function BenefitRow({
  icon: Icon,
  title,
  detail,
}: {
  icon: LucideIcon;
  title: string;
  detail: string;
}) {
  return (
    <li className="flex items-start gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-needs-soft text-needs-ink">
        <Icon className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-ink">{title}</p>
        <p className="mt-0.5 text-xs leading-relaxed text-muted">{detail}</p>
      </div>
    </li>
  );
}

const IOS_STEPS: Array<{ icon: LucideIcon; title: string; detail: string }> = [
  {
    icon: Share,
    title: 'Toca el botón Compartir',
    detail: 'En Safari está en la barra inferior; en iPad, arriba a la derecha.',
  },
  {
    icon: SquarePlus,
    title: 'Elige «Añadir a pantalla de inicio»',
    detail: 'Si no lo ves, desliza el menú de opciones.',
  },
  {
    icon: Plus,
    title: 'Toca «Añadir»',
    detail: 'AhorritosRD aparecerá como una app en tu pantalla de inicio.',
  },
];

const ANDROID_STEPS: Array<{ icon: LucideIcon; title: string; detail: string }> = [
  {
    icon: EllipsisVertical,
    title: 'Toca el menú del navegador',
    detail: 'Normalmente son los tres puntos ⋮ de la esquina superior derecha.',
  },
  {
    icon: Smartphone,
    title: 'Elige «Instalar app» o «Añadir a pantalla de inicio»',
    detail: 'El nombre exacto depende del navegador.',
  },
  {
    icon: Download,
    title: 'Confirma «Instalar» o «Añadir»',
    detail: 'Tendrás el icono de AhorritosRD junto a tus demás apps.',
  },
];

function InstallPromptDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: (dismissed?: boolean) => void;
}) {
  const snapshot = usePwaInstall();
  const toast = useToast();
  const [installing, setInstalling] = useState(false);
  const { installed, canPrompt, environment, inAppBrowser } = snapshot;

  async function handleInstall() {
    setInstalling(true);
    try {
      const outcome = await promptInstall();
      if (outcome === 'accepted') {
        toast('AhorritosRD se está instalando en tu dispositivo.', { tone: 'success' });
        onClose(false);
      } else if (outcome === 'dismissed') {
        onClose(true);
      }
      // 'unavailable': el estado cambia y se muestran las instrucciones manuales.
    } finally {
      setInstalling(false);
    }
  }

  function openInChrome() {
    window.location.href = buildChromeIntentUrl(window.location.href);
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast('Enlace copiado. Pégalo en Chrome o Safari para instalarla.', { tone: 'success' });
    } catch {
      toast('No pudimos copiar el enlace. Cópialo desde la barra de direcciones.', {
        tone: 'error',
      });
    }
  }

  const browserTarget = environment === 'ios' ? 'Safari' : 'Chrome';
  const isDesktop = environment === 'desktop';

  let title = 'Instala AhorritosRD';
  let description: string | undefined = isDesktop
    ? 'Instálala como aplicación de escritorio.'
    : 'Tenla a un toque en tu pantalla de inicio.';
  let body: ReactNode;
  let footer: ReactNode;

  if (installed) {
    title = 'AhorritosRD ya está instalada';
    description = undefined;
    body = (
      <div className="flex flex-col items-center gap-2 py-4 text-center">
        <span className="flex size-14 items-center justify-center rounded-full bg-savings-soft text-savings-ink">
          <Check className="size-7" aria-hidden="true" />
        </span>
        <p className="mt-1 text-sm font-bold text-ink">La app ya está en este dispositivo</p>
        <p className="max-w-xs text-xs leading-relaxed text-muted">
          Ábrela desde el icono de AhorritosRD en tu pantalla de inicio o en tu lista de
          aplicaciones. Se abrirá a pantalla completa, sin la barra del navegador.
        </p>
      </div>
    );
    footer = (
      <Button onClick={() => onClose(false)} block>
        Cerrar
      </Button>
    );
  } else if (inAppBrowser) {
    const canOpenChrome = environment === 'android';
    title = 'Abre AhorritosRD en tu navegador';
    description = undefined;
    body = (
      <div>
        <div className="flex items-center gap-3.5">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-2xl shadow-card"
          />
          <p className="min-w-0 text-sm leading-relaxed text-ink-soft">
            {canOpenChrome ? (
              <>
                Estás viendo AhorritosRD dentro de{' '}
                <strong className="text-ink">{inAppBrowser}</strong>. Ábrela en{' '}
                <strong className="text-ink">Chrome</strong> para instalarla en el menú de apps de
                tu teléfono o tablet.
              </>
            ) : environment === 'ios' ? (
              <>
                Estás viendo AhorritosRD dentro de{' '}
                <strong className="text-ink">{inAppBrowser}</strong>. Para instalarla en la pantalla
                de inicio de tu iPhone o iPad, abre este enlace en{' '}
                <strong className="text-ink">Safari</strong>.
              </>
            ) : (
              <>
                Estás viendo AhorritosRD dentro de{' '}
                <strong className="text-ink">{inAppBrowser}</strong>. Para instalarla como app, abre
                este enlace en tu navegador habitual.
              </>
            )}
          </p>
        </div>
        <ol className="mt-4 space-y-2.5">
          {canOpenChrome ? (
            <>
              <StepRow
                index={1}
                icon={SquareArrowOutUpRight}
                title="Abre este enlace en Chrome"
                detail="Pulsa «Abrir en Chrome». Si la app no lo permite, copia el enlace y pégalo en Chrome."
              />
              <StepRow
                index={2}
                icon={Download}
                title="Toca «Instalar aplicación»"
                detail="En Chrome te preguntaremos si quieres instalar AhorritosRD; al aceptar, el icono queda en tu menú de apps."
              />
            </>
          ) : (
            <>
              <StepRow
                index={1}
                icon={Copy}
                title="Copia el enlace de esta página"
                detail="Pulsa el botón de abajo o copia la dirección desde el menú de la app."
              />
              <StepRow
                index={2}
                icon={Share}
                title={`Pégalo en ${environment === 'desktop' ? 'tu navegador' : browserTarget}`}
                detail={
                  environment === 'ios'
                    ? 'Al abrirlo en Safari podrás usar Compartir → Añadir a pantalla de inicio.'
                    : 'Al abrirlo en Chrome podrás pulsar «Instalar app» o usar el menú ⋮.'
                }
              />
            </>
          )}
        </ol>
      </div>
    );
    footer = canOpenChrome ? (
      <>
        <Button variant="ghost" onClick={() => onClose(true)}>
          Ahora no
        </Button>
        <Button variant="secondary" icon={Copy} onClick={() => void copyLink()}>
          Copiar enlace
        </Button>
        <Button icon={SquareArrowOutUpRight} onClick={openInChrome}>
          Abrir en Chrome
        </Button>
      </>
    ) : (
      <>
        <Button variant="secondary" onClick={() => onClose(true)}>
          Entendido
        </Button>
        <Button icon={Copy} onClick={() => void copyLink()}>
          Copiar enlace
        </Button>
      </>
    );
  } else if (environment === 'ios') {
    title = 'Añade AhorritosRD a tu inicio';
    description = 'En iPhone y iPad se instala desde el menú Compartir del navegador.';
    body = (
      <div>
        <ol className="space-y-2.5">
          {IOS_STEPS.map((step, index) => (
            <StepRow
              key={step.title}
              index={index + 1}
              icon={step.icon}
              title={step.title}
              detail={step.detail}
            />
          ))}
        </ol>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          Si no ves la opción, abre este enlace en Safari. AhorritosRD se abrirá como una app y tus
          datos seguirán protegidos con tu cuenta.
        </p>
      </div>
    );
    footer = (
      <Button onClick={() => onClose(true)} block>
        Entendido
      </Button>
    );
  } else if (canPrompt) {
    body = (
      <div>
        <div className="flex items-center gap-3.5">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-2xl shadow-card"
          />
          <p className="min-w-0 text-sm leading-relaxed text-ink-soft">
            {isDesktop
              ? 'Instala AhorritosRD como aplicación de escritorio y ábrela como una app más, sin pasar por la tienda de aplicaciones.'
              : 'Añade AhorritosRD a tu pantalla de inicio y úsala como una app más, sin pasar por la tienda de aplicaciones.'}
          </p>
        </div>
        <ul className="mt-4 space-y-3">
          <BenefitRow
            icon={Smartphone}
            title={isDesktop ? 'Acceso directo en tu equipo' : 'Icono en tu pantalla de inicio'}
            detail={
              isDesktop
                ? 'La abres desde tu escritorio, menú de inicio o barra de tareas.'
                : 'La abres con un toque, igual que cualquier otra app.'
            }
          />
          <BenefitRow
            icon={AppWindow}
            title={isDesktop ? 'En su propia ventana' : 'A pantalla completa'}
            detail="Sin barra de direcciones ni pestañas del navegador."
          />
        </ul>
      </div>
    );
    footer = (
      <>
        <Button variant="secondary" onClick={() => onClose(true)} disabled={installing}>
          Ahora no
        </Button>
        <Button icon={Download} loading={installing} onClick={() => void handleInstall()}>
          Instalar aplicación
        </Button>
      </>
    );
  } else if (environment === 'android') {
    body = (
      <div>
        <div className="flex items-center gap-3.5">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-2xl shadow-card"
          />
          <p className="min-w-0 text-sm leading-relaxed text-ink-soft">
            Tu navegador no muestra la instalación automática, pero puedes añadir AhorritosRD a tu
            pantalla de inicio en unos pasos:
          </p>
        </div>
        <ol className="mt-4 space-y-2.5">
          {ANDROID_STEPS.map((step, index) => (
            <StepRow
              key={step.title}
              index={index + 1}
              icon={step.icon}
              title={step.title}
              detail={step.detail}
            />
          ))}
        </ol>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          Si tu navegador no muestra esa opción, abre el enlace en Chrome para instalarla.
        </p>
      </div>
    );
    footer = (
      <>
        <Button variant="secondary" icon={Copy} onClick={() => void copyLink()}>
          Copiar enlace
        </Button>
        <Button onClick={() => onClose(true)}>Entendido</Button>
      </>
    );
  } else {
    body = (
      <div>
        <div className="flex items-center gap-3.5">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={56}
            height={56}
            className="size-14 shrink-0 rounded-2xl shadow-card"
          />
          <p className="min-w-0 text-sm leading-relaxed text-ink-soft">
            Puedes instalar AhorritosRD como aplicación de escritorio desde Chrome o Edge: pulsa el
            icono de instalación de la barra de direcciones o abre el menú y elige «Instalar
            AhorritosRD».
          </p>
        </div>
        <p className="mt-4 text-xs leading-relaxed text-muted">
          En el teléfono, abre este mismo enlace en el navegador y te preguntaremos cómo instalarla.
        </p>
      </div>
    );
    footer = (
      <Button onClick={() => onClose(true)} block>
        Entendido
      </Button>
    );
  }

  return (
    <Modal
      open={open}
      onClose={() => onClose(true)}
      title={title}
      description={description}
      footer={footer}
    >
      {body}
    </Modal>
  );
}
