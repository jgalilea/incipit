/**
 * Plan B de Wikidata (decidido con el usuario el 23-12-2026): cuando Wikidata
 * rechaza al navegador (Wikimedia bloqueó el Brave del ordenador del usuario por
 * «tráfico automático»), la app pregunta aquí lo que pide el usuario (Buscar, la
 * ficha previa).
 *
 *   POST /api/wikidata  { kind, … }  →  la respuesta de Wikidata, tal cual
 *
 * - No es un intermediario abierto: recibe el tipo de consulta y sus datos, y la
 *   arma con las mismas funciones que la app (src/catalog/sparql.ts), que los
 *   comprueban. Lo demás, 400; también las consultas de completar la biblioteca,
 *   que nunca vienen por aquí.
 * - Se presenta a Wikidata con el contacto de la app en el User-Agent, como pide
 *   su política (https://w.wiki/4wJS).
 * - 60 consultas por minuto y por IP, y 600 por minuto en total (por centro de datos: así
 *   funcionan los límites de Cloudflare). No registra lo consultado.
 * - Las respuestas se guardan un día en la caché de Cloudflare (si la hay en este dominio):
 *   una consulta repetida no vuelve a llegar a Wikidata.
 * - No usa D1: no se cuenta en sus límites diarios. La respuesta pasa sin leerla
 *   (casi nada de CPU).
 * - En local (desarrollo y pruebas) no pregunta a Wikidata: las pruebas no salen
 *   a internet.
 */
import { buildSparql, sparqlUrl, WIKIDATA_AGENT } from '../src/catalog/sparql'
import { ApiError, readJson } from './http'
import { type Ctx, rateLimit } from './session'

export const WIKIDATA_TIMEOUT = 20_000

/**
 * Consultas que solo hace lo de fondo (completar la biblioteca), que nunca pasa por aquí (decidido con el
 * usuario el 24-12-2026: «no queremos que bloqueen el servidor»): ni se aceptan.
 */
const BACKGROUND_ONLY = new Set(['detailsForWorks', 'detailsForItems', 'genres'])

const CACHE_SECONDS = 86_400

/** La caché de Cloudflare, si este dominio la tiene (en workers.dev puede no hacer nada; en las pruebas no existe). */
function edgeCache(): Cache | null {
  try {
    return (globalThis as { caches?: { default?: Cache } }).caches?.default ?? null
  } catch {
    return null
  }
}

const answer = (body: BodyInit | null, cache: 'hit' | 'miss') =>
  new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Incipit-Cache': cache,
    },
  })

export async function wikidataProxy(ctx: Ctx): Promise<Response> {
  await rateLimit(ctx.env.WIKIDATA_LIMIT, ctx.ip)
  // Un tope para todos juntos: muchas IP a la vez no pueden cargar a Wikidata en nombre de Incipit.
  await rateLimit(ctx.env.WIKIDATA_GLOBAL_LIMIT, 'todos')
  const req = await readJson(ctx.request)
  const query = BACKGROUND_ONLY.has(String(req.kind)) ? null : buildSparql(req)
  if (!query) throw new ApiError('badRequest')
  if (ctx.url.hostname === 'localhost' || ctx.url.hostname === '127.0.0.1') throw new ApiError('busy')
  const url = sparqlUrl(query)
  const cache = edgeCache()
  const key = new Request(url)
  const hit = cache ? await cache.match(key).catch(() => undefined) : undefined
  if (hit) return answer(hit.body, 'hit')
  let res: Response
  try {
    res = await fetch(url, {
      headers: { Accept: 'application/sparql-results+json', 'User-Agent': WIKIDATA_AGENT },
      signal: AbortSignal.timeout(WIKIDATA_TIMEOUT),
    })
  } catch {
    throw new ApiError('busy')
  }
  if (!res.ok) {
    // Solo el código (nunca la consulta: lleva títulos y autores).
    console.error(`Wikidata respondió ${res.status} al servidor`)
    await res.body?.cancel()
    throw new ApiError(res.status === 429 || res.status >= 500 ? 'busy' : 'server')
  }
  const body = await res.arrayBuffer()
  if (cache) {
    await cache
      .put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` } }))
      .catch(() => undefined)
  }
  return answer(body, 'miss')
}
