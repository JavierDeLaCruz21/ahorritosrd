/**
 * Identidad de desarrollo y redes sociales de JavxDev.
 *
 * Los botones de redes sociales del pie de página muestran solo los perfiles
 * activos (WhatsApp e Instagram).
 */
export type SocialNetwork = 'whatsapp' | 'instagram';

export interface SocialLink {
  network: SocialNetwork;
  label: string;
  href: string;
}

export const DEVELOPER_NAME = 'JavxDev';

export const SOCIAL_LINKS: SocialLink[] = [
  {
    network: 'whatsapp',
    label: 'Escríbele a JavxDev por WhatsApp',
    href: 'https://wa.me/18295592331',
  },
  {
    network: 'instagram',
    label: 'Instagram de JavxDev',
    href: 'https://www.instagram.com/javxdev21/',
  },
];

/** Solo las redes que ya tienen un enlace configurado. */
export const ACTIVE_SOCIAL_LINKS = SOCIAL_LINKS.filter((link) => link.href.trim().length > 0);

/**
 * Encuesta de satisfacción (Google Forms). Mientras esté vacía (o no sea https)
 * el botón no aparece en ninguna pantalla. Para activarla, pega aquí el enlace
 * público del formulario o define `VITE_FEEDBACK_SURVEY_URL` al compilar.
 */
const SURVEY_LINK = '';

function resolveSurveyUrl(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  return /^https:\/\//i.test(trimmed) ? trimmed : '';
}

const surveyOverride = import.meta.env.VITE_FEEDBACK_SURVEY_URL as string | undefined;

export const FEEDBACK_SURVEY_URL = resolveSurveyUrl(
  surveyOverride?.trim() ? surveyOverride : SURVEY_LINK,
);
