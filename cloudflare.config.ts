/**
 * Despliegue en Cloudflare: un Worker que, de momento (fase 1), solo sirve
 * los archivos estáticos de la build (`npm run deploy` → `cf deploy ./dist`).
 * La fase 2 le añadirá el código de /api/portada y /api/libros.
 *
 * Las cabeceras (CSP, caché) van en dist/_headers, que genera la build.
 */
import { defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'incipit',
    compatibilityDate: '2026-12-21',
    assets: {
      // Cualquier ruta de la app (/libro/…, /estante/…) sirve index.html.
      notFoundHandling: 'single-page-application',
    },
    // incipit.<subdominio>.workers.dev; sin las URL de versión, que serían públicas.
    workersDev: true,
    previewUrls: false,
  },
})
