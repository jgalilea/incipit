/// <reference types="vitest/config" />
import { defineConfig, type PluginOption } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { cloudflare } from '@cloudflare/vite-plugin'
import { VitePWA } from 'vite-plugin-pwa'
import { bundleBudget } from './scripts/bundle-budget.ts'
import { securityHeaders } from './scripts/security-headers.ts'

/**
 * Plugins que solo tocan la app del navegador (entorno `client`): el Worker
 * (entorno del plugin de Cloudflare) no lleva service worker ni manifiesto.
 */
function clientOnly(plugins: PluginOption[]): PluginOption[] {
  return plugins.flat().map((p) => (p && typeof p === 'object' && 'name' in p ? { ...p, applyToEnvironment: (env: { name: string }) => env.name === 'client' } : p))
}

/** Vitest carga esta configuración: ahí no hace falta (ni conviene) arrancar workerd. */
const testing = !!process.env.VITEST

/**
 * La 2.0 se sirve desde la raíz de un Worker de Cloudflare (incipit.<subdominio>.workers.dev):
 * los recursos estáticos son la app y el código de worker/ responde en /api/*.
 *
 * El plugin de Cloudflare lee cloudflare.config.ts, ejecuta el Worker en workerd
 * con D1 local en `npm run dev` y `vite preview`, y deja la build en
 * .cloudflare/output (la app en workers/default/assets, el Worker en
 * workers/default/bundle), que es lo que sube `cf deploy`.
 */
export default defineConfig({
  base: '/',
  plugins: [
    !testing &&
      cloudflare({
        // Nunca bindings remotos: en local todo es simulado (D1 en .cloudflare/state).
        remoteBindings: false,
        // Las pruebas de extremo a extremo empiezan siempre con una D1 vacía.
        persistState: !process.env.INCIPIT_E2E,
        // Los tipos de Env están en worker/env.ts (con @cloudflare/workers-types).
        types: { generate: false },
      }),
    react(),
    securityHeaders(),
    // Presupuesto de JS al arrancar (gzip), decidido con el usuario: la build falla si se pasa.
    bundleBudget(120),
    ...clientOnly(VitePWA({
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
    })),
  ],
  build: {
    target: 'es2022',
    sourcemap: false,
  },
  environments: {
    // El Worker (entorno `ssr` del plugin de Cloudflare), minificado: ocupa la mitad y arranca antes.
    ssr: { build: { minify: true } },
  },
  test: {
    // El presupuesto de CPU del Worker (worker/cpu.test.ts) mide tiempos: con el resto de pruebas en
    // paralelo saldría inflado. `npm test` lo pasa después, solo (CPU_BUDGET=1).
    include: process.env.CPU_BUDGET ? ['worker/cpu.test.ts'] : ['src/**/*.test.ts', 'worker/**/*.test.ts'],
    exclude: process.env.CPU_BUDGET ? configDefaults.exclude : [...configDefaults.exclude, 'worker/cpu.test.ts'],
    environment: 'node',
    setupFiles: ['src/test/setup.ts'],
  },
})
