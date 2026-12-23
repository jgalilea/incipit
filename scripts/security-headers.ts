/**
 * Cabeceras de seguridad para el Worker de Cloudflare (archivo `_headers` de
 * los recursos estáticos). Se generan en cada build porque la CSP lleva el
 * hash del script en línea de index.html (el que pone el tema sin parpadeo).
 *
 * El único script de terceros es Turnstile (challenges.cloudflare.com, script
 * y su iframe), que solo se carga al activar la sincronización. Las imágenes y
 * los datos del catálogo vienen de Open Library; sus portadas redirigen a
 * archive.org. La cámara se permite a la propia app (lector de QR para vincular).
 *
 * Con el plugin de Cloudflare para Vite, la salida de la app (y este archivo)
 * está en .cloudflare/output/v1/workers/default/assets, que es lo que sube
 * `cf deploy`. Solo cubre los recursos estáticos: las respuestas de /api/*
 * llevan las cabeceras que pone el Worker.
 */
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'

export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
    (m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`,
  )
}

export function contentSecurityPolicy(html: string): string {
  const covers = 'https://covers.openlibrary.org https://archive.org https://*.archive.org'
  const turnstile = 'https://challenges.cloudflare.com'
  return [
    "default-src 'self'",
    `script-src 'self' ${inlineScriptHashes(html).join(' ')} ${turnstile}`,
    // El widget de Turnstile es un iframe.
    `frame-src ${turnstile}`,
    // React pone estilos en línea (anchos de barras, colores de los acentos).
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${covers}`,
    // Catálogos: Open Library, Wikidata, Wikipedia en español y la BNE.
    `connect-src 'self' https://openlibrary.org ${covers} https://query.wikidata.org https://es.wikipedia.org https://catalogo.bne.es`,
    "font-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ')
}

export function headersFile(html: string): string {
  return `/*
  Content-Security-Policy: ${contentSecurityPolicy(html)}
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(self), microphone=(), geolocation=(), interest-cohort=()
  Cross-Origin-Opener-Policy: same-origin

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/sw.js
  Cache-Control: no-cache
`
}

/**
 * Escribe `_headers` junto a index.html al terminar el build. Solo en el
 * entorno del navegador (`client`): el del Worker no tiene index.html, y los
 * recursos estáticos van a la carpeta de salida de `client`.
 */
export function securityHeaders(): Plugin {
  return {
    name: 'incipit:security-headers',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    closeBundle() {
      const outDir = this.environment.config.build.outDir
      const html = readFileSync(join(outDir, 'index.html'), 'utf8')
      writeFileSync(join(outDir, '_headers'), headersFile(html))
    },
  }
}
