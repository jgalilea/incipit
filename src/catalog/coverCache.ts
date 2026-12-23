/**
 * Lo que comparten el service worker y la precarga de portadas (sin nada del
 * DOM: lo importan los dos).
 */

/** Caché de portadas M (las de las listas, la Biblioteca y el resumen). */
export const COVERS_CACHE = 'incipit-covers-v2'
/** Caché pequeña de portadas L (las de la ficha), aparte: no expulsan a las M. */
export const COVERS_L_CACHE = 'incipit-covers-l-v1'
export const MAX_COVERS = 3000
export const MAX_COVERS_L = 300

/** Copia que `Cache.put` acepta aunque la respuesta venga de una redirección (las de Open Library siempre redirigen). */
export async function cacheable(res: Response): Promise<Response> {
  if (!res.redirected) return res.clone()
  return new Response(await res.clone().blob(), { status: 200, statusText: 'OK', headers: res.headers })
}

/** Caché donde va cada portada según su tamaño (las S de comprobar no se guardan). */
export function cacheFor(url: string): string | null {
  if (/-L\.jpg$/.test(url)) return COVERS_L_CACHE
  if (/-M\.jpg$/.test(url)) return COVERS_CACHE
  return null
}
