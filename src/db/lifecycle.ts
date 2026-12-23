/**
 * Soltar la base de datos cuando el navegador congela la pestaña.
 *
 * Android congela las pestañas de segundo plano. Si una pestaña de Incipit se
 * congela con la base de datos abierta (y, por mala suerte, a mitad de una
 * operación), las demás pestañas pueden quedarse esperando sin fin: eso vio el
 * usuario el 23-12-2026 con varias pestañas abiertas. Chrome recomienda cerrar
 * las conexiones de IndexedDB en el evento `freeze`; al volver, Dexie la abre
 * otra vez sola en la siguiente operación (`disableAutoOpen: false`).
 */
import type Dexie from 'dexie'

export function releaseWhenFrozen(db: Dexie): void {
  if (typeof document === 'undefined') return
  const release = () => {
    if (db.isOpen()) db.close({ disableAutoOpen: false })
  }
  document.addEventListener('freeze', release)
  // La caché de ida y vuelta (bfcache) también congela la página.
  addEventListener('pagehide', (e) => {
    if (e.persisted) release()
  })
}
