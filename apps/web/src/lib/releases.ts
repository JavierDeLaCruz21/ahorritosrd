/**
 * Novedades de cada versión de AhorritosRD ("cartel" de lanzamiento).
 *
 * Al publicar una versión nueva, actualiza `LATEST_RELEASE` con el número y las
 * mejoras. El aviso se mostrará una vez por versión en cada dispositivo y podrá
 * reabrirse desde el pie de página.
 */
export type ReleaseHighlightIcon = 'shield' | 'piggy' | 'heart';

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

export const RELEASE_SEEN_STORAGE_KEY = 'ahorritosrd-release-seen';

export const LATEST_RELEASE: AppRelease = {
  version: '1.1',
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

/** ¿Toca mostrar automáticamente el aviso de la versión actual en este dispositivo? */
export function shouldAutoShowRelease(): boolean {
  try {
    return localStorage.getItem(RELEASE_SEEN_STORAGE_KEY) !== LATEST_RELEASE.version;
  } catch {
    return false;
  }
}

/** Marca la versión actual como vista para no volver a abrir el aviso solo. */
export function markReleaseSeen(): void {
  try {
    localStorage.setItem(RELEASE_SEEN_STORAGE_KEY, LATEST_RELEASE.version);
  } catch {
    // Sin almacenamiento disponible: no se persiste el aviso.
  }
}
