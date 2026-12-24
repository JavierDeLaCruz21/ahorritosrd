import { useSyncExternalStore } from 'react';
import {
  CURRENT_APP_VERSION,
  compareVersions,
  formatReleaseVersion,
  isNewerVersion,
  markReleaseSeen,
  parseReleaseFeed,
  type AppRelease,
} from './releases';

/**
 * Actualización de la PWA con aviso previo.
 *
 * El service worker nuevo queda esperando (a partir de la versión 1.2) hasta que
 * la persona pulsa «Actualizar». La app abierta consulta `/version.json` —un
 * archivo estático sin caché que genera el build con la versión y las novedades—
 * al arrancar, al volver a primer plano, al recuperar conexión y cada pocos
 * minutos. Así también se enteran las pestañas y apps instaladas que llevan
 * mucho tiempo abiertas.
 *
 * La 1.1 conserva `skipWaiting` en el service worker (ver `vite.config.ts`) para
 * que las instalaciones 1.0, que no traen este aviso, puedan saltar a 1.1 al
 * abrir la app. Desde 1.2 el worker espera la confirmación de este módulo.
 */
const VERSION_FEED_URL = '/version.json';
export const UPDATE_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const REQUEST_MIN_GAP_MS = 10_000;
const UPDATE_WAIT_MS = 15_000;

export type AppUpdatePhase = 'idle' | 'available' | 'updating';

export interface AppUpdateSnapshot {
  phase: AppUpdatePhase;
  currentVersion: string;
  latest: AppRelease | null;
  deferred: boolean;
  error: string | null;
}

let snapshot: AppUpdateSnapshot = {
  phase: 'idle',
  currentVersion: CURRENT_APP_VERSION,
  latest: null,
  deferred: false,
  error: null,
};
const listeners = new Set<() => void>();

function updateSnapshot(patch: Partial<AppUpdateSnapshot>): void {
  snapshot = { ...snapshot, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useAppUpdate(): AppUpdateSnapshot {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => snapshot,
  );
}

let started = false;
let registration: ServiceWorkerRegistration | null = null;
let checkInFlight: Promise<void> | null = null;
let lastCheckAt = 0;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  const reg = await navigator.serviceWorker.register('/sw.js', {
    scope: '/',
    updateViaCache: 'none',
  });
  registration = reg;

  reg.addEventListener('updatefound', () => {
    const installing = reg.installing;
    if (!installing) return;
    const onStateChange = () => {
      if (installing.state === 'installed') {
        installing.removeEventListener('statechange', onStateChange);
        // El worker nuevo ya está listo (o esperando): refrescamos las novedades.
        void checkForUpdate(true);
      } else if (installing.state === 'redundant') {
        installing.removeEventListener('statechange', onStateChange);
      }
    };
    installing.addEventListener('statechange', onStateChange);
  });

  if (reg.waiting) void checkForUpdate(true);
}

function checkForUpdate(force = false): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (!force && Date.now() - lastCheckAt < REQUEST_MIN_GAP_MS) return Promise.resolve();
  if (checkInFlight) return checkInFlight;
  lastCheckAt = Date.now();

  const run = (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (registration) {
        // Busca un sw.js nuevo sin esperar a la próxima navegación.
        void registration.update().catch(() => undefined);
      }
      const response = await fetch(VERSION_FEED_URL, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) return;
      const release = parseReleaseFeed(await response.json());
      if (!release || !isNewerVersion(release.version, CURRENT_APP_VERSION)) return;
      if (snapshot.phase === 'updating') return;

      const changed =
        snapshot.latest === null || compareVersions(release.version, snapshot.latest.version) !== 0;
      updateSnapshot({
        phase: 'available',
        latest: release,
        deferred: changed ? false : snapshot.deferred,
        error: null,
      });
    } catch {
      // Sin conexión o respuesta inválida: se reintenta en la próxima comprobación.
    } finally {
      checkInFlight = null;
    }
  })();
  checkInFlight = run;
  return run;
}

interface ControllerWatcher {
  changed: Promise<boolean>;
  cancel: () => void;
}

function watchControllerChange(timeoutMs: number): ControllerWatcher {
  let settled = false;
  let resolveChanged: (changed: boolean) => void = () => undefined;
  let timer = 0;
  const changed = new Promise<boolean>((resolve) => {
    resolveChanged = resolve;
  });

  const onControllerChange = () => {
    settle(true);
  };
  function settle(value: boolean) {
    if (settled) return;
    settled = true;
    window.clearTimeout(timer);
    navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    resolveChanged(value);
  }

  timer = window.setTimeout(() => settle(false), timeoutMs);
  navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);

  return { changed, cancel: () => settle(false) };
}

/** Espera a que un worker que se está instalando llegue a instalado/activo/error. */
function waitForWorkerToSettle(worker: ServiceWorker, timeoutMs: number): Promise<void> {
  if (worker.state !== 'installing' && worker.state !== 'parsed') return Promise.resolve();

  return new Promise((resolve) => {
    let settled = false;
    let timer = 0;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      worker.removeEventListener('statechange', onStateChange);
      resolve();
    };
    const onStateChange = () => {
      if (
        worker.state === 'installed' ||
        worker.state === 'activated' ||
        worker.state === 'redundant'
      ) {
        finish();
      }
    };
    timer = window.setTimeout(finish, timeoutMs);
    worker.addEventListener('statechange', onStateChange);
  });
}

/**
 * Aplica la actualización: espera/activa el service worker pendiente, recuerda
 * la versión como vista para no repetir el cartel de novedades y recarga.
 * Devuelve el mensaje de error si no se pudo iniciar la recarga.
 */
export async function applyAppUpdate(): Promise<string | null> {
  if (snapshot.phase !== 'available') return null;
  const targetVersion = snapshot.latest?.version;
  updateSnapshot({ phase: 'updating', error: null });

  let watcher: ControllerWatcher | null = null;
  try {
    if ('serviceWorker' in navigator) {
      watcher = watchControllerChange(UPDATE_WAIT_MS);

      let reg = registration;
      if (!reg) {
        reg = (await navigator.serviceWorker.getRegistration('/').catch(() => undefined)) ?? null;
        registration = reg;
      }

      if (reg) {
        let worker = reg.waiting;
        if (!worker && reg.installing) {
          await waitForWorkerToSettle(reg.installing, UPDATE_WAIT_MS);
          worker = reg.waiting;
        }
        if (!worker) {
          await reg.update().catch(() => undefined);
          if (reg.installing) {
            await waitForWorkerToSettle(reg.installing, UPDATE_WAIT_MS);
          }
          worker = reg.waiting;
        }

        if (worker) {
          // El service worker nuevo espera; le pedimos que tome el control.
          worker.postMessage({ type: 'SKIP_WAITING' });
          const changed = await watcher.changed;
          if (!changed) throw new Error('El service worker no tomó el control a tiempo');
        } else {
          // Con skipWaiting el worker nuevo pudo activarse antes del clic.
          await Promise.race([watcher.changed, delay(1500).then(() => false)]);
        }
      } else {
        await Promise.race([watcher.changed, delay(600).then(() => false)]);
      }
    }

    if (targetVersion) markReleaseSeen(formatReleaseVersion(targetVersion));
    window.location.reload();
    return null;
  } catch {
    const error = 'No pudimos aplicar la actualización. Revisa tu conexión e inténtalo de nuevo.';
    updateSnapshot({ phase: 'available', error });
    return error;
  } finally {
    watcher?.cancel();
  }
}

/** El usuario decide actualizar más tarde: se muestra un aviso compacto. */
export function deferAppUpdate(): void {
  if (snapshot.phase !== 'available') return;
  updateSnapshot({ deferred: true });
}

/** Arranca el registro del service worker y las comprobaciones periódicas. */
export function startAppUpdate(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  if ('serviceWorker' in navigator) {
    void registerServiceWorker()
      .then(() => checkForUpdate(true))
      .catch(() => checkForUpdate(true));
  }

  const scheduleCheck = (force = false) => {
    if (document.visibilityState === 'hidden' && !force) return;
    void checkForUpdate(force);
  };

  window.setInterval(() => scheduleCheck(), UPDATE_CHECK_INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleCheck();
  });
  window.addEventListener('focus', () => scheduleCheck());
  window.addEventListener('online', () => scheduleCheck(true));
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) scheduleCheck(true);
  });

  scheduleCheck(true);
}
