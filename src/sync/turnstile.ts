/**
 * Cloudflare Turnstile al activar la sincronización (crear la cuenta). El
 * script de Cloudflare solo se carga en ese momento; la CSP lo permite
 * (scripts/security-headers.ts).
 *
 * En localhost (desarrollo y pruebas), o sin clave de sitio, no se carga nada
 * y se manda un token de relleno, que el Worker solo acepta en localhost con
 * el secreto de pruebas (`local-bypass`).
 *
 * La clave de sitio es pública: va en el código (o en `VITE_TURNSTILE_SITE_KEY`).
 */

interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string
  remove(id: string): void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

/** Clave de sitio del widget de Turnstile de incipit.jgalilea.workers.dev (pública). */
const PRODUCTION_SITE_KEY = '0x4AAAAAAG-NvdAdnfJBuOOA'
const SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || PRODUCTION_SITE_KEY
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let loading: Promise<TurnstileApi> | null = null

function loadScript(): Promise<TurnstileApi> {
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    // Si falla (sin red, un bloqueador…), se olvida: el siguiente intento lo vuelve a cargar.
    const fail = () => {
      loading = null
      s.remove()
      reject(new Error('Turnstile no se ha cargado'))
    }
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : fail())
    s.onerror = fail
    document.head.appendChild(s)
  })
  return loading
}

/** Pide un token a Turnstile, dibujando su recuadro (si hace falta) dentro de `container`. */
export async function turnstileToken(container: HTMLElement): Promise<string> {
  if (!SITE_KEY || location.hostname === 'localhost' || location.hostname === '127.0.0.1') return 'dev'
  const ts = await loadScript()
  return new Promise<string>((resolve, reject) => {
    const id = ts.render(container, {
      sitekey: SITE_KEY,
      language: 'es',
      appearance: 'interaction-only',
      callback: (token: string) => {
        resolve(token)
        setTimeout(() => ts.remove(id), 0)
      },
      'error-callback': () => {
        reject(new Error('Turnstile ha fallado'))
        setTimeout(() => ts.remove(id), 0)
      },
      'expired-callback': () => reject(new Error('Turnstile ha caducado')),
    })
  })
}
