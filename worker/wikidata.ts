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
 *   comprueban. Lo demás, 400.
 * - Se presenta a Wikidata con el contacto de la app en el User-Agent, como pide
 *   su política (https://w.wiki/4wJS).
 * - 60 consultas por minuto y por IP. No guarda ni registra lo consultado.
 * - No usa D1: no se cuenta en sus límites diarios. La respuesta pasa sin leerla
 *   (casi nada de CPU).
 * - En local (desarrollo y pruebas) no pregunta a Wikidata: las pruebas no salen
 *   a internet.
 */
import { buildSparql, sparqlUrl, WIKIDATA_AGENT } from '../src/catalog/sparql'
import { ApiError, readJson } from './http'
import { type Ctx, rateLimit } from './session'

export const WIKIDATA_TIMEOUT = 20_000

export async function wikidataProxy(ctx: Ctx): Promise<Response> {
  await rateLimit(ctx.env.WIKIDATA_LIMIT, ctx.ip)
  const query = buildSparql(await readJson(ctx.request))
  if (!query) throw new ApiError('badRequest')
  if (ctx.url.hostname === 'localhost' || ctx.url.hostname === '127.0.0.1') throw new ApiError('busy')
  let res: Response
  try {
    res = await fetch(sparqlUrl(query), {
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
  return new Response(res.body, {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })
}
