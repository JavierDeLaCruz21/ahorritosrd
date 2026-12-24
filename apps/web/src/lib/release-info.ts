/**
 * Datos puros de las novedades de versión de AhorritosRD.
 *
 * Se mantienen separados de `releases.ts` para que `vite.config.ts` pueda leer
 * `LATEST_RELEASE` al compilar y publicar `/version.json` sin tocar APIs del
 * navegador. El aviso de actualización de la PWA consulta ese archivo para
 * conocer la versión nueva y sus mejoras aunque la app abierta sea anterior.
 */
export type ReleaseHighlightIcon = 'shield' | 'piggy' | 'heart' | 'sparkles';

export interface ReleaseHighlight {
  icon: ReleaseHighlightIcon;
  title: string;
  description: string;
  /** Solo se muestra cuando la encuesta de satisfacción tiene URL configurada. */
  requiresSurveyUrl?: boolean;
}

export interface AppRelease {
  version: string;
  name: string;
  summary: string;
  highlights: ReleaseHighlight[];
}

const HIGHLIGHT_ICONS: readonly ReleaseHighlightIcon[] = ['shield', 'piggy', 'heart', 'sparkles'];

export const LATEST_RELEASE: AppRelease = {
  version: '1.2',
  name: 'Cuentas más seguras y ahorro desde el inicio',
  summary:
    'Seguimos mejorando AhorritosRD para que administres tu sueldo con más tranquilidad y desde tu primer objetivo.',
  highlights: [
    {
      icon: 'shield',
      title: 'Verificación en dos pasos (2FA)',
      description:
        'Protege tu cuenta con Google Authenticator, Microsoft Authenticator, Authy u otra app compatible. Incluye 10 códigos de recuperación de un solo uso.',
    },
    {
      icon: 'piggy',
      title: 'Ahorro previo en tu registro',
      description:
        'Si ya tenías dinero ahorrado, regístralo como aporte inicial de tu primera meta. Cuenta para tu meta, pero no como ahorro del mes.',
    },
    {
      icon: 'heart',
      title: 'Encuesta de satisfacción',
      description:
        'Cuando lleves unos días usando la app podrás contarnos qué te sirve y qué mejorar, desde el tablero o desde Ajustes › Opinión.',
      requiresSurveyUrl: true,
    },
  ],
};

/** Versión visible y corta: `1.2.0` → `1.2`, `1.0` → `1.0`. */
export function formatReleaseVersion(version: string): string {
  return version.trim().replace(/^v/i, '').replace(/\.0$/, '');
}

function versionParts(version: string): number[] {
  const core = version.trim().replace(/^v/i, '').split('-')[0] ?? '';
  return core.split('.').map((part) => Number.parseInt(part, 10) || 0);
}

/** Compara versiones numéricas (`1.1` y `1.1.0` son iguales). */
export function compareVersions(a: string, b: string): number {
  const left = versionParts(a);
  const right = versionParts(b);
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] ?? 0) - (right[index] ?? 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Firma estable de una edición de novedades (versión normalizada + contenido).
 * Cambia cuando se corrigen o amplían los textos de una misma versión, para que
 * el cartel vuelva a mostrarse una vez aunque ya se hubiera visto antes.
 */
export function releaseSeenToken(release: AppRelease = LATEST_RELEASE): string {
  const content = JSON.stringify([
    formatReleaseVersion(release.version),
    release.name,
    release.summary,
    release.highlights.map((item) => [
      item.icon,
      item.title,
      item.description,
      item.requiresSurveyUrl === true,
    ]),
  ]);
  let hash = 2166136261;
  for (let index = 0; index < content.length; index += 1) {
    hash ^= content.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${formatReleaseVersion(release.version)}-${(hash >>> 0).toString(36)}`;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareVersions(candidate, current) > 0;
}

/** Quita las mejoras que dependen de funciones opcionales no configuradas. */
export function filterReleaseHighlights(
  release: AppRelease,
  hasSurveyUrl: boolean,
): ReleaseHighlight[] {
  return release.highlights.filter((item) => !item.requiresSurveyUrl || hasSurveyUrl);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseHighlight(value: unknown): ReleaseHighlight | null {
  if (!isRecord(value)) return null;
  const title = typeof value.title === 'string' ? value.title.trim() : '';
  const description = typeof value.description === 'string' ? value.description.trim() : '';
  if (!title || !description) return null;
  const icon = HIGHLIGHT_ICONS.includes(value.icon as ReleaseHighlightIcon)
    ? (value.icon as ReleaseHighlightIcon)
    : 'sparkles';
  return {
    icon,
    title,
    description,
    ...(value.requiresSurveyUrl === true ? { requiresSurveyUrl: true } : {}),
  };
}

/** Valida el JSON de `/version.json` antes de usarlo en la interfaz. */
export function parseReleaseFeed(value: unknown): AppRelease | null {
  if (!isRecord(value)) return null;
  const version = typeof value.version === 'string' ? value.version.trim() : '';
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  const summary = typeof value.summary === 'string' ? value.summary.trim() : '';
  if (!version || !name || !summary) return null;
  const highlights = Array.isArray(value.highlights)
    ? value.highlights.map(parseHighlight).filter((item): item is ReleaseHighlight => item !== null)
    : [];
  return { version, name, summary, highlights };
}
