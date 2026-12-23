/// <reference lib="webworker" />
/**
 * Service worker de Incipit 2.0.
 *
 * La biblioteca vive en IndexedDB, así que sin conexión la app funciona entera:
 * solo hace falta que el armazón (precargado por Workbox) y las portadas ya
 * vistas estén en caché. Buscar libros nuevos sí necesita red.
 *
 * Dos lecciones de la v1 que no hay que perder:
 *  - Todos los `cache.match` usan `ignoreVary`: los servidores mandan
 *    `Vary: Accept-Encoding` (u `Origin`) y sin eso nunca hay acierto.
 *  - Las respuestas redirigidas se reescriben antes de guardarlas: `Cache.put`
 *    las rechaza, y las portadas de Open Library siempre redirigen a archive.org.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { cacheable, cacheFor, COVERS_L_CACHE, MAX_COVERS, MAX_COVERS_L } from './catalog/coverCache'

declare const self: ServiceWorkerGlobalScope

precacheAndRoute(self.__WB_MANIFEST, { ignoreURLParametersMatching: [/.*/] })
cleanupOutdatedCaches()

// Cualquier navegación (/libro/…, /estante/…) se sirve con el index.html precargado.
// /api/ queda fuera: es del Worker.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }))

// v2: las portadas se piden con CORS y se guardan con su tamaño real. Las de
// la v1 eran respuestas «opacas», que Chrome cuenta como ~7 MB cada una en el
// cupo de almacenamiento (y con cientos, el navegador acaba vaciando la caché).
// Las M van a una caché grande; las L (ficha), a otra pequeña, para que las que
// pide un resumen «desde siempre» no expulsen a las de la biblioteca.
const OLD_COVERS = ['incipit-covers-v1']
const MATCH: CacheQueryOptions = { ignoreVary: true }
const COVER_HOSTS = new Set(['covers.openlibrary.org'])

/** Recorta una caché a `max` entradas (las más antiguas fuera), sin hacerlo en cada escritura. */
const writes = new Map<string, number>()
async function trim(name: string, cache: Cache, max: number): Promise<void> {
  const n = (writes.get(name) ?? 0) + 1
  writes.set(name, n)
  // Listar 3.000 entradas en cada portada guardada era cuadrático durante la precarga.
  if (n % 50 !== 1) return
  const keys = await cache.keys()
  if (keys.length > max) await Promise.all(keys.slice(0, keys.length - max).map((k) => cache.delete(k)))
}

async function coverFirst(request: Request, name: string): Promise<Response> {
  const cache = await caches.open(name)
  const hit = await cache.match(request.url, MATCH)
  if (hit) return hit
  // Con CORS (Open Library y archive.org lo permiten) la respuesta no es opaca.
  const res = await fetch(request.url, { mode: 'cors', credentials: 'omit' }).catch(() => fetch(request))
  if (res.ok && res.type !== 'opaque') {
    // Un fallo al guardar nunca debe tumbar la respuesta que ya tenemos.
    await cache.put(request.url, await cacheable(res)).catch(() => undefined)
    void trim(name, cache, name === COVERS_L_CACHE ? MAX_COVERS_L : MAX_COVERS)
  }
  return res
}

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all(OLD_COVERS.map((name) => caches.delete(name))))
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  // Las miniaturas S (con ?default=false) solo sirven para comprobar si la portada
  // vale (el resultado se guarda en IndexedDB): no se guardan aquí.
  const name = COVER_HOSTS.has(url.hostname) && !url.searchParams.has('default') ? cacheFor(url.pathname) : null
  if (name) event.respondWith(coverFirst(request, name).catch(() => fetch(request)))
})

// La app avisa de que hay versión nueva y el usuario decide cuándo recargar.
self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting()
})
