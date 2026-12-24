import { LATEST_RELEASE } from './release-info';

export * from './release-info';

/**
 * Novedades de versión y versión compilada de AhorritosRD.
 *
 * `LATEST_RELEASE` vive en `release-info.ts` para compartirlo con el build de
 * Vite (`/version.json`). Aquí se guarda solo el estado local del cartel de
 * novedades, que se muestra una vez por versión en cada dispositivo.
 */
declare const __APP_VERSION__: string;

export const CURRENT_APP_VERSION =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : LATEST_RELEASE.version;

export const RELEASE_SEEN_STORAGE_KEY = 'ahorritosrd-release-seen';

/** ¿Toca mostrar automáticamente el aviso de la versión actual en este dispositivo? */
export function shouldAutoShowRelease(): boolean {
  try {
    return localStorage.getItem(RELEASE_SEEN_STORAGE_KEY) !== LATEST_RELEASE.version;
  } catch {
    return false;
  }
}

/** Marca una versión como vista para no volver a abrir el aviso solo. */
export function markReleaseSeen(version: string = LATEST_RELEASE.version): void {
  try {
    localStorage.setItem(RELEASE_SEEN_STORAGE_KEY, version);
  } catch {
    // Sin almacenamiento disponible: no se persiste el aviso.
  }
}
