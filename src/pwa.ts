/**
 * Registro del service worker. Solo en producción: en desarrollo, Vite sirve
 * los módulos al vuelo y un service worker con precarga solo estorba.
 *
 * Cuando hay versión nueva, se avisa con un evento y la app ofrece recargar
 * (nunca se recarga sola: podría cortar algo que el usuario está escribiendo).
 */
export const UPDATE_EVENT = 'incipit:update-ready'

let waiting: ServiceWorker | null = null

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const announce = (sw: ServiceWorker | null) => {
        if (!sw || !navigator.serviceWorker.controller) return
        waiting = sw
        window.dispatchEvent(new Event(UPDATE_EVENT))
      }
      announce(reg.waiting)
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing
        sw?.addEventListener('statechange', () => sw.state === 'installed' && announce(sw))
      })
      // Al volver a la app tras un rato, se comprueba si hay versión nueva.
      document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && reg.update().catch(() => undefined))
    } catch {
      // Sin service worker la app funciona igual (solo pierde el modo sin conexión).
    }
  })
}

/** Activa la versión nueva y recarga cuando el nuevo service worker toma el control. */
export function applyUpdate(): void {
  if (!waiting) return location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  waiting.postMessage('skip-waiting')
}
