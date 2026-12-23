/**
 * Presupuesto de JavaScript al arrancar: la suma (gzip) de los scripts que
 * carga index.html. Si se pasa, la build falla. Decidido con el usuario el
 * 21-12-2026: 120 KB (React 19 y Dexie ya suman ~92).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Plugin } from 'vite'

export function initialScripts(html: string): string[] {
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+\.js)"/g)].map((m) => m[1]!)
  const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/g)].map((m) => m[1]!)
  return [...new Set([...scripts, ...preloads])]
}

/** Solo mide el entorno del navegador (`client`): el código del Worker no cuenta. */
export function bundleBudget(limitKb: number): Plugin {
  return {
    name: 'incipit:bundle-budget',
    apply: 'build',
    applyToEnvironment: (env) => env.name === 'client',
    closeBundle() {
      const outDir = this.environment.config.build.outDir
      const html = readFileSync(join(outDir, 'index.html'), 'utf8')
      const files = initialScripts(html)
      const kb = files.reduce((sum, f) => sum + gzipSync(readFileSync(join(outDir, f.replace(/^\//, '')))).length, 0) / 1024
      const line = `JS al arrancar: ${kb.toFixed(1)} KB gzip (presupuesto: ${limitKb} KB)`
      if (kb > limitKb) throw new Error(`${line}. Carga bajo demanda lo que no haga falta en la Biblioteca.`)
      console.log(line)
    },
  }
}
