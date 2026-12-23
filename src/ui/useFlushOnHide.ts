import { useEffect, useRef } from 'react'

/**
 * Guarda lo pendiente al ocultarse la página (cambiar de app, cerrar la
 * pestaña o descartar la PWA en el móvil): ahí no se desmonta nada y lo
 * escrito en los últimos instantes se perdía.
 */
export function useFlushOnHide(flush: () => void): void {
  const ref = useRef(flush)
  ref.current = flush
  useEffect(() => {
    const onHide = () => ref.current()
    const onVisibility = () => document.visibilityState === 'hidden' && ref.current()
    window.addEventListener('pagehide', onHide)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', onHide)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
}
