/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { bundleBudget } from './scripts/bundle-budget.ts'
import { securityHeaders } from './scripts/security-headers.ts'

// La 2.0 se sirve desde la raíz de un Worker de Cloudflare (incipit.<subdominio>.workers.dev).
export default defineConfig({
  base: '/',
  plugins: [
    react(),
    securityHeaders(),
    // Presupuesto de JS al arrancar (gzip), decidido con el usuario: la build falla si se pasa.
    bundleBudget(120),
    VitePWA({
      // Service worker propio (src/sw.ts): Workbox solo pone la lista de precarga.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      registerType: 'prompt',
      injectRegister: false,
      injectManifest: {
        // Lo pesado que se carga bajo demanda (importación, exportación) también
        // se precarga: la app tiene que funcionar entera sin conexión.
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
      },
      manifest: {
        name: 'Incipit · Diario de lecturas',
        short_name: 'Incipit',
        description: 'Tu diario de lecturas: qué lees, qué tienes pendiente y qué has terminado.',
        lang: 'es',
        dir: 'ltr',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#ffffff',
        theme_color: '#ffffff',
        categories: ['books', 'lifestyle', 'productivity'],
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Los iconos ya entran por globPatterns: sin esto se precargarían dos veces.
      includeManifestIcons: false,
      devOptions: { enabled: false },
    }),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
  },
})
