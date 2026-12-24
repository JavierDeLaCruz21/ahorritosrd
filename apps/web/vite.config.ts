import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { LATEST_RELEASE, compareVersions } from './src/lib/release-info';

const appVersion = (
  JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

// La 1.1 debe seguir activando el service worker nuevo al instante para rescatar
// instalaciones 1.0 (no tienen aviso de actualización). Desde 1.2 el worker nuevo
// queda esperando y AppUpdateDialog lo activa cuando la persona pulsa «Actualizar».
const autoActivateWorker = compareVersions(appVersion, '1.1.0') <= 0;

if (compareVersions(appVersion, LATEST_RELEASE.version) !== 0) {
  console.warn(
    `[ahorritosrd] apps/web/package.json (${appVersion}) y LATEST_RELEASE (${LATEST_RELEASE.version}) no coinciden: actualiza ambos al publicar una versión.`,
  );
}

/**
 * Publica `/version.json` con la versión compilada y las novedades de la misma.
 * La app abierta lo consulta sin caché para detectar versiones nuevas aunque
 * lleve días abierta o instalada, y mostrar el aviso con las funciones añadidas.
 */
function releaseFeedPlugin(): Plugin {
  const feed = {
    version: appVersion,
    name: LATEST_RELEASE.name,
    summary: LATEST_RELEASE.summary,
    highlights: LATEST_RELEASE.highlights,
  };
  const body = `${JSON.stringify(feed, null, 2)}\n`;
  return {
    name: 'ahorritosrd-release-feed',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: body });
    },
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(body);
      });
    },
  };
}

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    react(),
    tailwindcss(),
    releaseFeedPlugin(),
    VitePWA({
      // El registro y el aviso de actualización los gestiona `lib/appUpdate.ts`.
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png', 'robots.txt'],
      manifest: {
        id: '/',
        name: 'AhorritosRD — Tu sueldo en tres sobres',
        short_name: 'AhorritosRD',
        description:
          'Organiza tu sueldo con la regla 50/30/20 (Necesidades, Deudas y Ahorro) en pesos dominicanos.',
        lang: 'es-DO',
        dir: 'ltr',
        theme_color: '#F6F5F1',
        background_color: '#F6F5F1',
        display: 'standalone',
        display_override: ['standalone'],
        orientation: 'portrait-primary',
        start_url: '/',
        scope: '/',
        categories: ['finance', 'productivity'],
        screenshots: [
          {
            src: '/screenshots/inicio.png',
            sizes: '484x832',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Tablero: tu mes en tres sobres',
          },
          {
            src: '/screenshots/presupuesto.png',
            sizes: '484x832',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Presupuesto: regla 50/30/20 y sobres',
          },
          {
            src: '/screenshots/ahorro.png',
            sizes: '484x832',
            type: 'image/png',
            form_factor: 'narrow',
            label: 'Ahorro: sobre del mes y metas',
          },
        ],
        shortcuts: [
          {
            name: 'Inicio',
            short_name: 'Inicio',
            url: '/',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Presupuesto',
            short_name: 'Presupuesto',
            url: '/presupuesto',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Ahorro',
            short_name: 'Ahorro',
            url: '/ahorro',
            icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,webmanifest}'],
        // Las capturas solo las usa el instalador; no hace falta precargarlas.
        globIgnores: ['screenshots/**'],
        navigateFallback: '/index.html',
        // Las rutas de la API nunca se resuelven con el index.html de la PWA.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: autoActivateWorker,
        // A propósito no cacheamos respuestas de /api: los saldos deben ser siempre
        // frescos y no queremos datos financieros persistidos en el caché del SW.
        // `version.json` tampoco se precarga (globPatterns no incluye .json).
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
  preview: {
    port: 4173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          query: ['@tanstack/react-query'],
          icons: ['lucide-react'],
        },
      },
    },
  },
});
