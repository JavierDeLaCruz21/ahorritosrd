/**
 * Genera los iconos de la PWA a partir de un SVG (anillo 50/30/20; azul = Necesidades,
 * naranja = Deseos, verde = Ahorro). Uso:
 *
 *   pnpm --filter @ahorritosrd/web icons
 *
 * Requiere `sharp` (devDependency). Los PNG quedan en `public/icons/`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(here, '../public');
const iconsDir = resolve(publicDir, 'icons');

const COLORS = {
  bg: '#101828',
  needs: '#2F6BFF',
  wants: '#FF8A3D',
  savings: '#12B76A',
};

/**
 * Anillo dividido en 50 % / 30 % / 20 %.
 * @param {{ size: number, inset: number, stroke: number }} opts
 */
function ringSvg({ size, inset, stroke }) {
  const center = size / 2;
  const radius = center - inset - stroke / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = stroke * 1.15;
  const shares = [
    { color: COLORS.needs, share: 0.5, start: 0 },
    { color: COLORS.wants, share: 0.3, start: 0.5 },
    { color: COLORS.savings, share: 0.2, start: 0.8 },
  ];
  const arcs = shares
    .map(({ color, share, start }) => {
      const length = circumference * share - gap;
      const offset = -(circumference * start + gap / 2);
      return `<circle cx="${center}" cy="${center}" r="${radius}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${length.toFixed(2)} ${(circumference - length).toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 ${center} ${center})" />`;
    })
    .join('\n    ');
  return { radius, circumference, arcs, center };
}

function iconSvg({ size, rounded, bleed }) {
  const stroke = size * 0.115;
  const { arcs } = ringSvg({
    size,
    inset: bleed ? size * 0.2 : size * 0.02,
    stroke,
  });
  const bg = rounded
    ? `<rect x="0" y="0" width="${size}" height="${size}" rx="${size * 0.225}" fill="${COLORS.bg}" />`
    : `<rect x="0" y="0" width="${size}" height="${size}" fill="${COLORS.bg}" />`;
  // Pequeño punto central a juego con el anillo.
  const dot = `<circle cx="${size / 2}" cy="${size / 2}" r="${Math.max(2, size * 0.022)}" fill="#F6F5F1" opacity="0.9" />`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${bg}
  <g>
    ${arcs}
  </g>
  ${dot}
</svg>`;
}
void ringSvg;

const standard = iconSvg({ size: 512, rounded: true, bleed: false });
const maskable = iconSvg({ size: 512, rounded: false, bleed: true });
const favicon = iconSvg({ size: 64, rounded: true, bleed: false });
void ringSvg;

async function main() {
  await mkdir(iconsDir, { recursive: true });

  const outputs = [
    { file: 'icon-192.png', svg: standard, size: 192 },
    { file: 'icon-512.png', svg: standard, size: 512 },
    { file: 'icon-maskable-512.png', svg: maskable, size: 512 },
    {
      file: 'apple-touch-icon.png',
      svg: iconSvg({ size: 180, rounded: false, bleed: false }),
      size: 180,
    },
    { file: 'favicon-32.png', svg: favicon, size: 32 },
  ];

  for (const { file, svg, size } of outputs) {
    // Para los iconos "any" renderizamos el SVG a 1024 y luego reducimos con Lanczos
    // para bordes más suaves; `size` es el lado de salida.
    const source = svg.replace(/width="\d+" height="\d+"/, 'width="1024" height="1024"');
    const png = await sharp(Buffer.from(source), { density: 96 * 4 })
      .resize(size, size, { kernel: 'lanczos3' })
      .png({ compressionLevel: 9 })
      .toBuffer();
    await writeFile(resolve(iconsDir, file), png);
    console.log(`[icons] ${file} (${size}×${size})`);
  }

  await writeFile(resolve(publicDir, 'favicon.svg'), favicon);
  console.log('[icons] favicon.svg');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
