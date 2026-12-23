import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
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
        skipWaiting: true,
        // A propósito no cacheamos respuestas de /api: los saldos deben ser siempre
        // frescos y no queremos datos financieros persistidos en el caché del SW.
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
