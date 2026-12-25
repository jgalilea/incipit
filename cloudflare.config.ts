/**
 * Despliegue en Cloudflare: un solo Worker sirve la PWA (recursos estáticos) y
 * la API de cuentas y sincronización, el plan B de Wikidata y la traducción (worker/, en /api/*). Diseño en
 * docs/v2/sincronizacion.md.
 *
 * - La build (`npm run build`, con el plugin de Cloudflare para Vite) deja la
 *   app y el Worker en .cloudflare/output; `npm run deploy` la sube con
 *   `cf deploy --prebuilt`.
 * - Las cabeceras de la app (CSP, caché) van en el _headers de los recursos
 *   estáticos, que genera la build. Las de la API las pone el Worker.
 * - En local (`npm run dev`, `vite preview`, pruebas e2e) todo se simula: D1 en
 *   .cloudflare/state y el secreto en .dev.vars (ver .dev.vars.example).
 */
import { bindings, defineConfig } from 'cf/config'

export default defineConfig({
  worker: {
    name: 'incipit',
    compatibilityDate: '2026-12-21',
    entrypoint: './worker/index.ts',
    assets: {
      // Cualquier ruta de la app (/libro/…, /estante/…) sirve index.html.
      notFoundHandling: 'single-page-application',
      // El Worker solo recibe la API; lo demás va directo a los recursos estáticos.
      runWorkerFirst: ['/api/*'],
    },
    env: {
      // Cuentas, sesiones, passkeys y registros sincronizados (esquema en worker/schema.ts).
      // Creada el 23-12-2026 con jurisdicción UE (los datos no salen de la Unión Europea).
      DB: bindings.d1({ name: 'incipit', id: 'f5a66279-d3bc-44ad-bff2-c0639289b656' }),
      // Crear cuenta y entrar (clave, código o passkey): 10 por minuto y por IP.
      AUTH_LIMIT: bindings.rateLimit({ namespace: '1001', simple: { limit: 10, period: 60 } }),
      // El resto de la API: 120 por minuto y por usuario.
      API_LIMIT: bindings.rateLimit({ namespace: '1002', simple: { limit: 120, period: 60 } }),
      // Wikidata a través del servidor, cuando rechaza al navegador (worker/wikidata.ts): 60 por minuto y por IP.
      WIKIDATA_LIMIT: bindings.rateLimit({ namespace: '1003', simple: { limit: 60, period: 60 } }),
      // …y 600 por minuto entre todos (por centro de datos): muchas IP no pueden cargar a Wikidata en nombre de Incipit.
      WIKIDATA_GLOBAL_LIMIT: bindings.rateLimit({ namespace: '1004', simple: { limit: 600, period: 60 } }),
      // Traducir sinopsis (worker/translate.ts). En local no se usa (respuesta simulada).
      AI: bindings.ai(),
      // Traducciones: 10 por minuto y por IP, y 60 entre todos (la IA gratuita tiene un cupo diario).
      TRANSLATE_LIMIT: bindings.rateLimit({ namespace: '1005', simple: { limit: 10, period: 60 } }),
      TRANSLATE_GLOBAL_LIMIT: bindings.rateLimit({ namespace: '1006', simple: { limit: 60, period: 60 } }),
      // Clave secreta del widget de Turnstile (crear cuenta).
      TURNSTILE_SECRET: bindings.secret(),
    },
    // incipit.<subdominio>.workers.dev; sin las URL de versión, que serían públicas.
    workersDev: true,
    previewUrls: false,
  },
})
