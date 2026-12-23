import { useSyncExternalStore } from 'react';

/**
 * Instalación de la PWA (AhorritosRD).
 *
 * - Android (Chrome/Edge/Samsung Internet): el navegador emite
 *   `beforeinstallprompt`; lo guardamos y lo disparamos con un botón propio
 *   dentro de un gesto del usuario. El instalador nativo pide confirmación.
 * - iOS/iPadOS (Safari/WebKit): no existe API de instalación; la guía explica
 *   «Compartir → Añadir a pantalla de inicio».
 * - Navegadores integrados (WhatsApp, Instagram...) no permiten instalar:
 *   se ofrece copiar el enlace para abrirlo en Chrome o Safari.
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt: () => Promise<void>;
}

export type InstallEnvironment = 'ios' | 'android' | 'desktop';

export interface PwaInstallSnapshot {
  /** La app ya se está ejecutando como aplicación instalada. */
  installed: boolean;
  /** Hay un `beforeinstallprompt` disponible para lanzar el instalador nativo. */
  canPrompt: boolean;
  environment: InstallEnvironment;
  /** Nombre de la app si estamos en su navegador integrado, o null. */
  inAppBrowser: string | null;
  isMobile: boolean;
}

const DISMISS_STORAGE_KEY = 'ahorritosrd-install-prompt-dismissed-at';
export const INSTALL_DISMISS_COOLDOWN_DAYS = 7;
const DISMISS_COOLDOWN_MS = INSTALL_DISMISS_COOLDOWN_DAYS * 24 * 60 * 60 * 1000;
/** Espera antes de preguntar sola, para no tapar la primera pintura. */
export const AUTO_PROMPT_DELAY_MS = 2800;

const IN_APP_BROWSERS: Array<[RegExp, string]> = [
  [/Instagram/i, 'Instagram'],
  [/Messenger/i, 'Messenger'],
  [/FBAN|FBAV|FB_IAB|FBIOS/i, 'Facebook'],
  [/WhatsApp/i, 'WhatsApp'],
  [/MicroMessenger/i, 'WeChat'],
  [/\bLine\//i, 'LINE'],
  [/TikTok|BytedanceWebview|musical_ly/i, 'TikTok'],
  [/Snapchat/i, 'Snapchat'],
  [/LinkedInApp/i, 'LinkedIn'],
  [/Twitter/i, 'X'],
  [/\bGSA\//i, 'la app de Google'],
];

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let currentSnapshot: PwaInstallSnapshot | null = null;
const listeners = new Set<() => void>();

function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const navigatorStandalone = (navigator as Navigator & { standalone?: boolean }).standalone;
  return (
    navigatorStandalone === true ||
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: minimal-ui)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  );
}

function isIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ se presenta como Mac de escritorio, pero con pantalla táctil.
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

function detectInAppBrowser(): string | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent;
  for (const [pattern, name] of IN_APP_BROWSERS) {
    if (pattern.test(ua)) return name;
  }
  // WebView genérico de Android (muchas apps abren enlaces aquí dentro).
  if (/; wv\)/i.test(ua)) return 'un navegador integrado';
  return null;
}

function readSnapshot(): PwaInstallSnapshot {
  if (typeof window === 'undefined') {
    return {
      installed: false,
      canPrompt: false,
      environment: 'desktop',
      inAppBrowser: null,
      isMobile: false,
    };
  }
  const installed = isStandalone();
  const environment: InstallEnvironment = isIos() ? 'ios' : isAndroid() ? 'android' : 'desktop';
  return {
    installed,
    canPrompt: !installed && deferredPrompt !== null,
    environment,
    inAppBrowser: detectInAppBrowser(),
    isMobile: environment !== 'desktop',
  };
}

function sameSnapshot(a: PwaInstallSnapshot, b: PwaInstallSnapshot): boolean {
  return (
    a.installed === b.installed &&
    a.canPrompt === b.canPrompt &&
    a.environment === b.environment &&
    a.inAppBrowser === b.inAppBrowser &&
    a.isMobile === b.isMobile
  );
}

function getPwaInstallSnapshot(): PwaInstallSnapshot {
  const next = readSnapshot();
  if (!currentSnapshot || !sameSnapshot(currentSnapshot, next)) currentSnapshot = next;
  return currentSnapshot;
}

function emitChange(): void {
  const next = readSnapshot();
  if (currentSnapshot && sameSnapshot(currentSnapshot, next)) return;
  currentSnapshot = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Hook reactivo con el estado de instalación de la PWA. */
export function usePwaInstall(): PwaInstallSnapshot {
  return useSyncExternalStore(subscribe, getPwaInstallSnapshot, getPwaInstallSnapshot);
}

export function clearInstallPromptDismissed(): void {
  try {
    localStorage.removeItem(DISMISS_STORAGE_KEY);
  } catch {
    // Sin almacenamiento disponible: no hay nada que limpiar.
  }
}

export function markInstallPromptDismissed(now = Date.now()): void {
  try {
    localStorage.setItem(DISMISS_STORAGE_KEY, String(now));
  } catch {
    // Sin almacenamiento disponible: se volverá a preguntar en la próxima visita.
  }
}

/** ¿Toca volver a preguntar sola? (sí tras el enfriamiento de 7 días). */
export function shouldAutoShowInstallPrompt(now = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY);
    if (!raw) return true;
    const timestamp = Number(raw);
    if (!Number.isFinite(timestamp)) return true;
    return now - timestamp >= DISMISS_COOLDOWN_MS;
  } catch {
    return true;
  }
}

/**
 * Construye una URL `intent://` de Android para abrir un enlace en Chrome
 * desde el navegador integrado de otra app (WhatsApp, Instagram...). Si Chrome
 * no está instalado, Android abre `browser_fallback_url` en el navegador actual.
 */
export function buildChromeIntentUrl(href: string): string {
  const url = new URL(href);
  const scheme = url.protocol.replace(':', '');
  const hostAndPath = `${url.host}${url.pathname}${url.search}`;
  return `intent://${hostAndPath}#Intent;scheme=${scheme};package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url.href)};end`;
}

/**
 * Lanza el instalador nativo. Solo puede usarse una vez por evento recibido
 * y debe llamarse desde un clic (gesto del usuario).
 */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  const event = deferredPrompt;
  if (!event) return 'unavailable';
  // Consumimos el evento, pero no notificamos hasta terminar para que el
  // diálogo no cambie de contenido mientras está abierto el instalador nativo.
  deferredPrompt = null;
  try {
    await event.prompt();
    const choice = await event.userChoice;
    if (choice.outcome === 'accepted') clearInstallPromptDismissed();
    else markInstallPromptDismissed();
    return choice.outcome;
  } catch {
    return 'unavailable';
  } finally {
    emitChange();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Evitamos el banner genérico del navegador: mostramos nuestra propia pregunta.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emitChange();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    clearInstallPromptDismissed();
    emitChange();
  });

  const standaloneQuery = window.matchMedia('(display-mode: standalone)');
  if (typeof standaloneQuery.addEventListener === 'function') {
    standaloneQuery.addEventListener('change', emitChange);
  }
}
