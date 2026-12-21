/**
 * Enrutado mínimo con la History API (el Worker y el service worker sirven
 * index.html para cualquier ruta). No hace falta más para seis pantallas.
 */
import { useSyncExternalStore } from 'react'
import type { Status } from './lib/model'

export type Route =
  | { name: 'library' }
  | { name: 'shelf'; status: Status }
  | { name: 'book'; id: string }
  | { name: 'search'; q?: string }
  | { name: 'manual' }
  | { name: 'settings' }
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
  const parts = path.replace(/\/+$/, '').split('/').filter(Boolean).map(decodeURIComponent)
  const [a, b] = parts
  if (!a) return { name: 'library' }
  if (a === 'estante' && b && SHELF_SLUGS[b]) return { name: 'shelf', status: SHELF_SLUGS[b] }
  if (a === 'libro' && b) return { name: 'book', id: b }
  if (a === 'buscar') return { name: 'search', q: new URLSearchParams(search).get('q') ?? undefined }
  if (a === 'nuevo') return { name: 'manual' }
  if (a === 'ajustes') return { name: 'settings' }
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
      return route.q ? `/buscar?q=${encodeURIComponent(route.q)}` : '/buscar'
    case 'manual':
      return '/nuevo'
    case 'settings':
      return '/ajustes'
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

if (typeof window !== 'undefined') window.addEventListener('popstate', emit)

/** Profundidad de la navegación dentro de la app, guardada en cada entrada del historial. */
const depth = () => (typeof history.state?.depth === 'number' ? (history.state.depth as number) : 0)

export function navigate(to: Route | string, opts: { replace?: boolean } = {}): void {
  const url = typeof to === 'string' ? to : href(to)
  if (url === location.pathname + location.search) return
  if (opts.replace) history.replaceState({ depth: depth() }, '', url)
  else history.pushState({ depth: depth() + 1 }, '', url)
  emit()
  window.scrollTo(0, 0)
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
