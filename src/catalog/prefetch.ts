/**
 * Descarga por adelantado las portadas de la biblioteca, en segundo plano.
 *
 * Open Library tarda a veces 10 segundos o más en servir una portada (redirige
 * a archive.org), y antes cada una se pedía la primera vez que aparecía en
 * pantalla. Ahora, cuando la app está quieta, se bajan las que falten a la
 * misma caché que usa el service worker, y al entrar en la Biblioteca ya están.
 */
import type { Book } from '../lib/model'
import { cacheable, COVERS_CACHE, MAX_COVERS } from './coverCache'
import { coverUrl } from './covers'

export { COVERS_CACHE }
const PARALLEL = 3

let running = false
const pending: number[] = []
const known = new Set<number>()

async function work(cache: Cache): Promise<void> {
  for (let id = pending.shift(); id !== undefined; id = pending.shift()) {
    if (!navigator.onLine) {
      // Sin conexión se deja para otra pasada (antes se quedaban como «conocidas» y no se reintentaban).
      for (const p of [id, ...pending]) known.delete(p)
      pending.length = 0
      return
    }
    const url = coverUrl(id, 'M')
    try {
      if (await cache.match(url, { ignoreVary: true })) continue
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' })
      // Con el service worker activo, él ya la ha guardado al pasar: no se escribe dos veces.
      if (res.ok && !navigator.serviceWorker?.controller) await cache.put(url, await cacheable(res))
    } catch {
      // Se reintentará en la próxima pasada.
      known.delete(id)
    }
  }
}

/**
 * Pone en cola las portadas de estos libros (en este orden) que aún no estén
 * guardadas. Se puede llamar a menudo: no repite las que ya conoce.
 *
 * Solo las primeras que caben en la caché: con más libros, las del final expulsaban a las prioritarias.
 */
export async function prefetchCovers(books: Book[]): Promise<void> {
  if (typeof caches === 'undefined') return
  const fit = new Set<number>()
  for (const b of books) {
    if (fit.size >= MAX_COVERS) break
    if (b.coverId) fit.add(b.coverId)
  }
  for (const id of fit) {
    if (!known.has(id)) {
      known.add(id)
      pending.push(id)
    }
  }
  if (running || !pending.length) return
  running = true
  try {
    const cache = await caches.open(COVERS_CACHE)
    await Promise.all(Array.from({ length: PARALLEL }, () => work(cache)))
  } finally {
    running = false
  }
  // Pueden haber llegado más mientras tanto.
  if (pending.length) void prefetchCovers([])
}

/** Primero lo que se ve al abrir la app: leyendo, luego leídos, luego el resto. */
export function coverPriority(books: Book[]): Book[] {
  const rank = { reading: 0, read: 1, toRead: 2, abandoned: 3 } as const
  return [...books].sort((a, b) => rank[a.status] - rank[b.status])
}
