/**
 * Identidad de desarrollo y redes sociales de JavxDev.
 *
 * Para activar los botones de redes sociales en el pie de página, completa
 * `href` con el enlace real de cada perfil (por ejemplo, `https://wa.me/...`).
 * Los enlaces vacíos no se muestran, así que la marca de agua sigue limpia
 * hasta que estén disponibles.
 */
export type SocialNetwork = 'whatsapp' | 'instagram' | 'x';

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
  { network: 'x', label: 'X (Twitter) de JavxDev', href: '' },
];

/** Solo las redes que ya tienen un enlace configurado. */
export const ACTIVE_SOCIAL_LINKS = SOCIAL_LINKS.filter((link) => link.href.trim().length > 0);
