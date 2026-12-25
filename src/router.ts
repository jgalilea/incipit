/**
 * Enrutado mínimo con la History API (el Worker y el service worker sirven
 * index.html para cualquier ruta). No hace falta más para seis pantallas.
 */
import { useSyncExternalStore } from 'react'
import type { Status } from './lib/model'
import { backTransition, withCoverTransition } from './ui/coverTransition'

export type Route =
  | { name: 'library' }
  | { name: 'shelf'; status: Status }
  | { name: 'book'; id: string }
  /** `theme`: el género que se está explorando (sin nada escrito). Lo comprueba Buscar. */
  | { name: 'search'; q?: string; theme?: string }
  | { name: 'manual'; isbn?: string }
  | { name: 'settings' }
  /** Ajustes → «Sincronizar dispositivos». `link`: se llegó leyendo el QR con la cámara del sistema. */
  | { name: 'sync'; link?: boolean }
  | { name: 'privacy' }
  | { name: 'summary' }
  | { name: 'import' }
  | { name: 'review' }
  | { name: 'notFound' }

const SHELF_SLUGS: Record<string, Status> = {
  leyendo: 'reading',
  pendientes: 'toRead',
  leidos: 'read',
  abandonados: 'abandoned',
}

export const shelfSlug = (s: Status) => Object.entries(SHELF_SLUGS).find(([, v]) => v === s)![0]

export function parse(path: string, search = ''): Route {
  // Una dirección mal codificada («/libro/%E0») no puede romper la app: se deja tal cual.
  const decode = (p: string) => {
    try {
      return decodeURIComponent(p)
    } catch {
      return p
    }
  }
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean).map(decode)
  const [a, b] = parts
  if (!a) return { name: 'library' }
  if (a === 'estante' && b && SHELF_SLUGS[b]) return { name: 'shelf', status: SHELF_SLUGS[b] }
  if (a === 'libro' && b) return { name: 'book', id: b }
  if (a === 'buscar') {
    const params = new URLSearchParams(search)
    const theme = params.get('tema')
    return { name: 'search', q: params.get('q') ?? undefined, ...(theme ? { theme } : {}) }
  }
  if (a === 'nuevo') {
    const isbn = new URLSearchParams(search).get('isbn')
    return isbn && /^\d{13}$/.test(isbn) ? { name: 'manual', isbn } : { name: 'manual' }
  }
  if (a === 'ajustes' && b === 'sincronizar') return { name: 'sync' }
  if (a === 'ajustes') return { name: 'settings' }
  // El QR de vinculación lleva /vincular#CÓDIGO: el código va en el fragmento, que no llega al servidor.
  if (a === 'vincular') return { name: 'sync', link: true }
  if (a === 'privacidad') return { name: 'privacy' }
  if (a === 'resumen') return { name: 'summary' }
  if (a === 'importar') return { name: 'import' }
  if (a === 'revisar') return { name: 'review' }
  return { name: 'notFound' }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'library':
    case 'notFound':
      return '/'
    case 'shelf':
      return `/estante/${shelfSlug(route.status)}`
    case 'book':
      return `/libro/${encodeURIComponent(route.id)}`
    case 'search':
      if (route.q) return `/buscar?q=${encodeURIComponent(route.q)}`
      return route.theme ? `/buscar?tema=${encodeURIComponent(route.theme)}` : '/buscar'
    case 'manual':
      return route.isbn ? `/nuevo?isbn=${route.isbn}` : '/nuevo'
    case 'settings':
      return '/ajustes'
    case 'sync':
      return route.link ? '/vincular' : '/ajustes/sincronizar'
    case 'privacy':
      return '/privacidad'
    case 'summary':
      return '/resumen'
    case 'import':
      return '/importar'
    case 'review':
      return '/revisar'
  }
}

const listeners = new Set<() => void>()
let current = typeof location === 'undefined' ? '/' : location.pathname + location.search

function emit() {
  current = location.pathname + location.search
  listeners.forEach((l) => l())
}

/**
 * La posición de desplazamiento la guarda la app en cada entrada del historial
 * (y no el navegador): al volver atrás hay que restaurarla en el mismo
 * momento en que se pinta la pantalla, para que la portada vuelva a su sitio.
 */
if (typeof window !== 'undefined') {
  history.scrollRestoration = 'manual'
  window.addEventListener('popstate', () =>
    backTransition(() => {
      emit()
      restoreScroll(typeof history.state?.scrollY === 'number' ? (history.state.scrollY as number) : 0)
    }),
  )
}

/**
 * Vuelve a la posición guardada. Si la pantalla aún no es tan alta (los datos
 * de IndexedDB llegan un instante después: con una lista larga, el navegador
 * recortaba la posición y «atrás» no volvía al libro), se reintenta cada vez
 * que crece, durante 1,5 s como mucho y solo si el usuario no se ha movido.
 */
function restoreScroll(y: number): void {
  window.scrollTo(0, y)
  if (y === 0 || Math.abs(window.scrollY - y) < 2) return
  let stop = false
  const cancel = () => {
    stop = true
    ro.disconnect()
    window.removeEventListener('wheel', cancel)
    window.removeEventListener('touchstart', cancel)
    window.removeEventListener('keydown', cancel)
  }
  const ro = new ResizeObserver(() => {
    if (stop) return
    window.scrollTo(0, y)
    if (Math.abs(window.scrollY - y) < 2) cancel()
  })
  ro.observe(document.body)
  window.addEventListener('wheel', cancel, { passive: true })
  window.addEventListener('touchstart', cancel, { passive: true })
  window.addEventListener('keydown', cancel)
  setTimeout(cancel, 1500)
}

/** Profundidad de la navegación dentro de la app, guardada en cada entrada del historial. */
const depth = () => (typeof history.state?.depth === 'number' ? (history.state.depth as number) : 0)

export interface NavigateOptions {
  replace?: boolean
  /** Portada que se ha tocado: vuela a la ficha del libro. */
  cover?: HTMLElement | null
}

export function navigate(to: Route | string, opts: NavigateOptions = {}): void {
  const url = typeof to === 'string' ? to : href(to)
  if (url === location.pathname + location.search) return
  const update = () => {
    if (opts.replace) history.replaceState({ depth: depth() }, '', url)
    else {
      history.replaceState({ ...history.state, scrollY: window.scrollY }, '')
      history.pushState({ depth: depth() + 1 }, '', url)
    }
    emit()
    window.scrollTo(0, 0)
  }
  const bookId = typeof to !== 'string' && to.name === 'book' ? to.id : null
  withCoverTransition(bookId, update, opts.cover)
}

/**
 * Cambia la dirección sin navegar ni repintar (Buscar guarda ahí lo que se
 * escribe): así «atrás» vuelve a esa búsqueda. No avisa a la app a propósito.
 */
export function replaceUrlSilently(to: Route): void {
  const url = href(to)
  if (url !== location.pathname + location.search) history.replaceState(history.state, '', url)
}

/** Vuelve atrás si se llegó desde la app; si se entró por un enlace directo, va a la ruta indicada. */
export function back(fallback: Route): void {
  if (depth() > 0) history.back()
  else navigate(fallback, { replace: true })
}

export function useRoute(): Route {
  const url = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
  const [path, query = ''] = url.split('?')
  return parse(path!, query ? `?${query}` : '')
}
