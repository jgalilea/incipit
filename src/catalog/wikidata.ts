/**
 * Wikidata: lo que Open Library no tiene bien. Medido con la biblioteca real
 * (analisis.md §9): cubre el 82 % de las obras.
 *  - Saga y número de tomo, con el nombre de la saga en español si existe.
 *  - Título de la obra en español.
 *  - País del autor (lo necesita el resumen anual).
 *  - Género de la obra (solo de fondo).
 *  - Su artículo de la Wikipedia en español (sinopsis en español).
 *
 * Se llega a la obra por su «Open Library ID» (P648) y, si no lo tiene, por el
 * autor (Open Library guarda a menudo su id de Wikidata) y el título.
 * Solo se envían ids de Open Library y de Wikidata, títulos y autores.
 *
 * Las consultas se arman en ./sparql.ts. Van directas desde el navegador; si
 * Wikidata rechaza al navegador, lo que pide el usuario va a través del servidor
 * de Incipit («plan B», abajo).
 */
import { db } from '../db/db'
import { catalogFetch, CatalogError, memoryCache, type FetchOptions } from './openLibrary'
import { buildSparql, SPARQL_LIMITS, sparqlUrl, WIKIDATA_AGENT, WORKS_OF_AUTHORS_LIMIT, type SparqlRequest } from './sparql'
import { normalize } from './text'
import { isLatinName } from '../lib/names'

export { WIKIDATA_AGENT }

interface Binding {
  [k: string]: { value: string } | undefined
}

type SparqlResponse = { results?: { bindings?: Binding[] } } | null

/* -------------------------------------------------- plan B: por el servidor */

/**
 * Wikimedia bloqueó el Brave del ordenador del usuario (23-12-2026: 403, «tráfico
 * automático», que el navegador ve como un error de CORS). Plan B, decidido con el
 * usuario: si Wikidata rechaza al navegador, lo que pide el usuario (Buscar, la ficha
 * previa) se pregunta a través del servidor de Incipit, que se presenta con su contacto
 * y no guarda nada. Se recuerda una hora: mientras tanto no se insiste con Wikidata
 * desde el navegador. Lo de fondo (completar la biblioteca) nunca va por el servidor:
 * espera a que Wikidata vuelva a responder.
 */
export const WIKIDATA_VIA_SERVER = '/api/wikidata'
const VIA_KEY = 'incipit.wikidataPorServidor'
const VIA_FOR = 60 * 60_000
let viaUntil = 0

function throughServer(): boolean {
  if (Date.now() < viaUntil) return true
  try {
    const saved = Number(localStorage.getItem(VIA_KEY))
    if (saved > Date.now()) viaUntil = saved
  } catch {
    // Sin localStorage: solo en memoria.
  }
  return Date.now() < viaUntil
}

function rememberBlocked(): void {
  viaUntil = Date.now() + VIA_FOR
  try {
    localStorage.setItem(VIA_KEY, String(viaUntil))
  } catch {
    // Sin localStorage: solo en memoria.
  }
}

/** ¿Ha rechazado Wikidata a este navegador en la última hora? (Lo de fondo espera; la cola se para.) */
export const wikidataRejected = (): boolean => throughServer()

/** Lo que pidió el usuario sin guardarlo en IndexedDB (las sagas de Buscar): para volver atrás sin repetirlo. */
const answers = memoryCache<Binding[]>()

/** Para las pruebas: vuelve a ir directo (y olvida lo respondido). */
export function resetWikidataRoute(): void {
  answers.clear()
  viaUntil = 0
  try {
    localStorage.removeItem(VIA_KEY)
  } catch {
    // Nada que quitar.
  }
}

/** ¿Es un rechazo de Wikidata? (403 o 429, o «no se pudo contactar» con conexión: así llegan sin CORS.) */
const isRejection = (e: unknown) => e instanceof CatalogError && (e.status === 0 || e.status === 403 || e.status === 429)

async function viaServer(req: SparqlRequest, url: string, opts: FetchOptions): Promise<Binding[]> {
  if (opts.persist) {
    const hit = await db.http.get(url)
    if (hit && Date.now() - hit.fetchedAt < (opts.maxAge ?? 30 * 86_400_000)) return (hit.body as SparqlResponse)?.results?.bindings ?? []
  }
  if (opts.signal?.aborted) throw new CatalogError('Cancelado', 'aborted')
  const timeout = AbortSignal.timeout(25_000)
  let res: Response
  try {
    res = await fetch(WIKIDATA_VIA_SERVER, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(req),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    })
  } catch {
    if (opts.signal?.aborted) throw new CatalogError('Cancelado', 'aborted')
    throw new CatalogError('No se pudo preguntar a Wikidata a través de Incipit', 'server', 0)
  }
  if (!res.ok) throw new CatalogError(`Incipit respondió ${res.status} al preguntar a Wikidata`, 'server', res.status)
  let body: SparqlResponse
  try {
    body = (await res.json()) as SparqlResponse
  } catch {
    throw new CatalogError('Incipit devolvió una respuesta de Wikidata que no se entiende', 'server', res.status)
  }
  if (opts.persist) await db.http.put({ url, body, fetchedAt: Date.now() })
  return body?.results?.bindings ?? []
}

/**
 * Una consulta a Wikidata: directa y, si rechaza al navegador y la pide el usuario, por el servidor.
 * Lo de fondo, si Wikidata rechazó a este navegador en la última hora, ni pregunta (segunda revisión
 * independiente, 24-12-2026: cada pasada de la cola volvía a preguntar desde el navegador).
 */
async function ask(req: SparqlRequest, opts: FetchOptions): Promise<Binding[]> {
  const query = buildSparql(req)
  if (!query) return []
  const url = sparqlUrl(query)
  if (opts.persist || opts.background) return fetchRows(req, url, opts)
  const known = answers.get(url)
  if (known) return known
  const rows = await fetchRows(req, url, opts)
  answers.set(url, rows)
  return rows
}

async function fetchRows(req: SparqlRequest, url: string, opts: FetchOptions): Promise<Binding[]> {
  if (throughServer()) {
    if (opts.background) throw new CatalogError('Wikidata rechaza a este navegador: lo de fondo espera', 'server', 403)
    return viaServer(req, url, opts)
  }
  try {
    const res = await catalogFetch<SparqlResponse>(url, {
      ...opts,
      // Directo, un solo intento: el reintento de lo del usuario es el servidor, y lo de fondo, si Wikidata no
      // responde o rechaza, se para ahí (y recuerda el rechazo al primero: antes lo intentaba cuatro veces en
      // tres minutos sin CORS, tercera revisión independiente del 24-12-2026).
      retries: 0,
      headers: { Accept: 'application/sparql-results+json', 'Api-User-Agent': WIKIDATA_AGENT },
    })
    return res?.results?.bindings ?? []
  } catch (e) {
    // Solo un rechazo va por el servidor (y se recuerda); un 5xx es que Wikidata está mal: preguntar
    // otra vez por otro camino solo la cargaría más.
    if (!isRejection(e)) throw e
    rememberBlocked()
    if (opts.background) throw e
    return viaServer(req, url, opts)
  }
}

const qid = (uri?: string) => uri?.split('/').pop()

export interface WikidataSeries {
  item: string
  name: string
  /** Nombre en español (si no, el inglés). */
  spanish: boolean
  index?: string
  /** Todas sus etiquetas (español, multilingüe, inglés): para reconocerla con otro nombre en Open Library. */
  labels?: string[]
}

export interface WikidataInfo {
  item: string
  titleEs?: string
  series?: WikidataSeries
  /** Países de los autores, en español. */
  countries: string[]
  /** Título del artículo de la Wikipedia en español. */
  wikipediaEs?: string
}

/** Las sagas tipo «universo» (Cosmere, universo Metro…) son demasiado amplias si hay otra más concreta. */
const UNIVERSE = /univers|cosmere|multivers|mundo de|world of|saga completa/i

/** De varias sagas, la más útil: con número, con nombre en español y que no sea un universo. */
export function pickSeries(list: WikidataSeries[]): WikidataSeries | undefined {
  const score = (s: WikidataSeries) => (s.index ? 4 : 0) + (s.spanish ? 2 : 0) + (UNIVERSE.test(s.name) ? -5 : 0)
  return [...list].sort((a, b) => score(b) - score(a))[0]
}

/**
 * Desde 2025 Wikidata guarda muchos nombres una sola vez como etiqueta
 * «multilingüe» (mul) en vez de repetirlos en cada idioma: la saga «Harry
 * Potter» solo tiene esa. Orden: español, multilingüe, inglés.
 */
/** Nombre de la saga de una fila; la multilingüe vale como española (es el mismo nombre en todos). */
function seriesName(r: Binding): { name: string; spanish: boolean } | null {
  const name = r.ses?.value ?? r.smul?.value ?? r.sen?.value
  return name ? { name, spanish: !!(r.ses ?? r.smul) } : null
}

/** Un país por autor: donde nació (país actual) o, si no consta, su nacionalidad actual. */
export function authorCountries(rows: Binding[]): string[] {
  const byAuthor = new Map<string, { born: Set<string>; citizen: Set<string> }>()
  for (const r of rows) {
    const a = r.a?.value
    if (!a) continue
    const e = byAuthor.get(a) ?? { born: new Set<string>(), citizen: new Set<string>() }
    if (r.born) e.born.add(r.born.value)
    if (r.citizen) e.citizen.add(r.citizen.value)
    byAuthor.set(a, e)
  }
  const pick = (set: Set<string>) => [...set].sort((x, y) => x.localeCompare(y, 'es'))[0]
  return [...new Set([...byAuthor.values()].map((e) => pick(e.born) ?? pick(e.citizen)).filter((c): c is string => !!c))]
}

export function parseDetails(rows: Binding[]): WikidataInfo | null {
  if (!rows.length) return null
  const series = new Map<string, WikidataSeries>()
  let titleEs: string | undefined
  let wiki: string | undefined
  for (const r of rows) {
    titleEs ??= r.es?.value
    wiki ??= r.wiki?.value
    const s = qid(r.s?.value)
    const label = seriesName(r)
    const labels = [r.ses?.value, r.smul?.value, r.sen?.value].filter((l): l is string => !!l)
    if (s && label && !series.has(s)) series.set(s, { item: s, ...label, index: r.n?.value, labels })
  }
  return {
    item: qid(rows[0]!.w?.value)!,
    titleEs,
    series: pickSeries([...series.values()]),
    countries: authorCountries(rows),
    wikipediaEs: wiki ? decodeURIComponent(wiki.split('/wiki/')[1] ?? '').replace(/_/g, ' ') : undefined,
  }
}

/**
 * La obra en Wikidata. `authorQids`: ids de Wikidata de sus autores (vienen
 * en la ficha del autor de Open Library); `titles`: títulos con los que
 * buscarla entre las obras del autor si no hay enlace directo.
 */
export async function findWikidata(
  workId: string,
  authorQids: string[],
  titles: string[],
  opts: FetchOptions = {},
  /** Ya se sabe que no tiene enlace directo (se preguntó con otras en wikidataForWorks): solo por autor y título. */
  notLinked = false,
): Promise<WikidataInfo | null> {
  const o: FetchOptions = { persist: true, retries: 2, ...opts }
  // Ids comprobados antes de meterlos en la consulta: los de autor vienen de Open Library (editable
  // por cualquiera) y un valor preparado podría cambiar la consulta y meter datos falsos.
  if (!/^OL\d+W$/.test(workId)) return null
  authorQids = authorQids.filter((q) => /^Q\d+$/.test(q))
  let item = notLinked ? undefined : qid((await ask({ kind: 'workByOl', workId }, o))[0]?.w?.value)
  if (!item && authorQids.length) {
    const wanted = new Set(titles.map(normalize).filter(Boolean))
    const rows = await ask({ kind: 'worksOfAuthors', authors: authorQids.slice(0, 10) }, o)
    item = qid(rows.find((r) => wanted.has(normalize(r.l?.value ?? '')))?.w?.value)
  }
  if (!item || !/^Q\d+$/.test(item)) return null
  return parseDetails(await ask({ kind: 'details', item }, o))
}

/**
 * Lo de findWikidata para varias obras a la vez, por su enlace directo (P648): completar la
 * biblioteca pregunta así, de 20 en 20, en vez de dos o tres consultas por libro (para no
 * saturar Wikidata, que llegó a bloquear el Brave del usuario el 23-12-2026). Las que no salen
 * no tienen enlace: se buscan después por autor y título, una a una.
 */
export const WORKS_PER_QUERY = 20

export async function wikidataForWorks(workIds: string[], opts: FetchOptions = {}): Promise<Map<string, WikidataInfo>> {
  const ids = [...new Set(workIds.filter((id) => /^OL\d+W$/.test(id)))].slice(0, WORKS_PER_QUERY)
  const out = new Map<string, WikidataInfo>()
  if (!ids.length) return out
  const rows = await ask({ kind: 'detailsForWorks', works: ids }, opts)
  const byWork = new Map<string, Binding[]>()
  for (const r of rows) {
    const id = r.olid?.value
    if (id) byWork.set(id, [...(byWork.get(id) ?? []), r])
  }
  for (const [id, list] of byWork) {
    // Si la obra de Open Library está en dos elementos de Wikidata, solo el primero (no se mezclan).
    const first = list[0]!.w?.value
    const info = parseDetails(list.filter((r) => r.w?.value === first))
    if (info) out.set(id, info)
  }
  return out
}

/**
 * Las obras de cada autor en Wikidata (con sus títulos), de 5 en 5 autores. Lo ya traído en la misma pasada
 * no se vuelve a pedir (`cache`). Si Wikidata corta la lista (llega al LIMIT: Agatha Christie, Stephen King
 * o Isaac Asimov pasan de 1.500 filas cada uno), se pide autor por autor; un autor que solo ya llega al
 * tope queda en null (lista incompleta). Tercera revisión independiente, 24-12-2026.
 */
async function worksOfAuthors(qids: string[], opts: FetchOptions, cache: Map<string, Binding[] | null>): Promise<void> {
  const missing = qids.filter((q) => !cache.has(q))
  for (let i = 0; i < missing.length; i += 5) {
    const group = missing.slice(i, i + 5)
    const rows = await ask({ kind: 'worksOfAuthors', authors: group }, opts)
    if (rows.length < WORKS_OF_AUTHORS_LIMIT) for (const a of group) cache.set(a, rows.filter((r) => qid(r.a?.value) === a))
    else if (group.length === 1) cache.set(group[0]!, null)
    // Cortada: autor por autor, en orden (lo de fondo va de una consulta en una).
    else for (const a of group) await worksOfAuthors([a], opts, cache)
  }
}

/**
 * Las obras sin enlace directo, de varias a la vez (completar la biblioteca): una consulta para las obras
 * de todos sus autores (de 5 en 5 autores) y otra para los datos de las que se encuentren por título. Antes
 * eran dos consultas por libro. Devuelve, por obra de Open Library, lo encontrado o null si no está. Una
 * obra que no se encuentra y tiene algún autor con la lista cortada no se devuelve: va por su cuenta.
 */
export async function wikidataByAuthors(
  works: { workId: string; authorQids: string[]; titles: string[] }[],
  opts: FetchOptions = {},
  cache = new Map<string, Binding[] | null>(),
): Promise<Map<string, WikidataInfo | null>> {
  const out = new Map<string, WikidataInfo | null>()
  const qids = [...new Set(works.flatMap((w) => w.authorQids.filter((q) => /^Q\d+$/.test(q))))]
  await worksOfAuthors(qids, opts, cache)
  const itemOf = new Map<string, string>()
  for (const w of works) {
    const wanted = new Set(w.titles.map(normalize).filter(Boolean))
    const lists = w.authorQids.map((a) => cache.get(a))
    const row = lists.flatMap((l) => l ?? []).find((r) => wanted.has(normalize(r.l?.value ?? '')))
    const item = qid(row?.w?.value)
    if (item && /^Q\d+$/.test(item)) itemOf.set(w.workId, item)
    // Con la lista de algún autor cortada, que no salga no quiere decir que no esté.
    else if (!lists.includes(null)) out.set(w.workId, null)
  }
  const items = [...new Set(itemOf.values())]
  const byItem = new Map<string, WikidataInfo>()
  for (let i = 0; i < items.length; i += WORKS_PER_QUERY) {
    const found = await ask({ kind: 'detailsForItems', items: items.slice(i, i + WORKS_PER_QUERY) }, opts)
    const grouped = new Map<string, Binding[]>()
    for (const r of found) {
      const w = qid(r.w?.value)
      if (w) grouped.set(w, [...(grouped.get(w) ?? []), r])
    }
    for (const [w, list] of grouped) {
      const info = parseDetails(list)
      if (info) byItem.set(w, info)
    }
  }
  for (const [workId, item] of itemOf) out.set(workId, byItem.get(item) ?? null)
  return out
}

/**
 * El género (P136) de varios elementos, en español o, si no tiene, en inglés: un elemento sin
 * género sale con la lista vacía. De 50 en 50. Solo de fondo (el servidor ni acepta la consulta):
 * si Wikidata rechaza al navegador, lanza y se deja para otra pasada.
 */
export async function wikidataGenres(items: string[], opts: FetchOptions = {}): Promise<Map<string, string[]>> {
  const ids = [...new Set(items.filter((q) => /^Q\d+$/.test(q)))]
  const out = new Map<string, string[]>(ids.map((q) => [q, []]))
  for (let i = 0; i < ids.length; i += SPARQL_LIMITS.genres) {
    const rows = await ask({ kind: 'genres', items: ids.slice(i, i + SPARQL_LIMITS.genres) }, { persist: true, ...opts, background: true })
    for (const r of rows) {
      const label = r.es?.value ?? r.en?.value ?? r.mul?.value
      const list = out.get(qid(r.w?.value) ?? '')
      if (label && list && !list.includes(label)) list.push(label)
    }
  }
  return out
}

/** Resumen del artículo de la Wikipedia en español (su primer apartado). */
export async function wikipediaSummary(title: string, opts: FetchOptions = {}): Promise<string | null> {
  const res = await catalogFetch<{ extract?: string; type?: string }>(
    `https://es.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
    { persist: true, retries: 2, ...opts },
  )
  if (!res?.extract || res.type === 'disambiguation') return null
  return res.extract
}

/**
 * La saga de varias obras de una vez (para la lista de resultados de Buscar):
 * una sola consulta por sus ids de Open Library (P648). Las que no tengan
 * enlace directo no salen aquí; la ficha previa las busca también por autor.
 */
export async function seriesForWorks(workIds: string[], opts: FetchOptions = {}): Promise<Map<string, WikidataSeries>> {
  const ids = workIds.filter((id) => /^OL\d+W$/.test(id))
  const out = new Map<string, WikidataSeries>()
  if (!ids.length) return out
  // Cada búsqueda da una consulta distinta: guardarla solo llenaría la caché.
  const rows = await ask({ kind: 'seriesForWorks', works: ids.slice(0, 60) }, opts)
  const byWork = new Map<string, Map<string, WikidataSeries>>()
  for (const r of rows) {
    const work = r.olid?.value
    const s = qid(r.s?.value)
    const label = seriesName(r)
    if (!work || !s || !label) continue
    const list = byWork.get(work) ?? new Map<string, WikidataSeries>()
    if (!list.has(s)) list.set(s, { item: s, ...label, index: r.n?.value })
    byWork.set(work, list)
  }
  for (const [work, list] of byWork) {
    const best = pickSeries([...list.values()])
    if (best) out.set(work, best)
  }
  return out
}

/**
 * Segunda pasada para la lista de Buscar: las obras sin enlace directo en
 * Wikidata se buscan por título (en español, multilingüe o inglés) y autor,
 * todas en una consulta. Es lo que hacía la ficha previa al abrirla; así la
 * saga está antes de ordenar.
 */
export async function seriesByTitle(
  works: { workId: string; titles: string[]; author?: string }[],
  opts: FetchOptions = {},
): Promise<Map<string, WikidataSeries>> {
  const out = new Map<string, WikidataSeries>()
  const pairs = works.flatMap((w) =>
    w.author
      ? // Wikidata compara el título letra a letra: también en tipo oración («Palabras Radiantes», «CAMINO DE LOS REYES»).
        [...new Set(w.titles.filter(Boolean).flatMap((t) => [t, t.charAt(0).toUpperCase() + t.slice(1).toLowerCase()]))].map((t) => ({
          workId: w.workId,
          title: t,
          author: w.author!.toLowerCase(),
        }))
      : [],
  ).filter((p) => p.title.length <= 300 && p.author.length <= 300)
  if (!pairs.length) return out
  // En trozos: con 20 resultados, una sola consulta por GET podía pasar de 8 KB y que la rechazaran.
  const chunks: (typeof pairs)[] = []
  for (let i = 0; i < pairs.length; i += 25) chunks.push(pairs.slice(i, i + 25))
  const rows = (
    await Promise.all(
      chunks.map((chunk) => ask({ kind: 'seriesByTitle', pairs: chunk.map(({ title, author }) => ({ title, author })) }, opts)),
    )
  ).flat()
  const byPair = new Map<string, Map<string, WikidataSeries>>()
  for (const r of rows) {
    const k = `${r.t?.value}|${r.au?.value}`
    const s = qid(r.s?.value)
    const label = seriesName(r)
    if (!s || !label) continue
    const list = byPair.get(k) ?? new Map<string, WikidataSeries>()
    if (!list.has(s)) list.set(s, { item: s, ...label, index: r.n?.value })
    byPair.set(k, list)
  }
  for (const p of pairs) {
    const list = byPair.get(`${p.title}|${p.author}`)
    const best = list && pickSeries([...list.values()])
    if (best && !out.has(p.workId)) out.set(p.workId, best)
  }
  return out
}

/**
 * Nombres de autores en alfabeto latino, por su id de Open Library (OL…A): la
 * etiqueta multilingüe o, si no, la inglesa de Wikidata. Romanizado, pero sin
 * traducir al español («Leo Tolstoy», no «León Tolstói»; decidido con el usuario
 * el 23-12-2026). Una sola consulta para todos.
 */
/** Lo ya preguntado en esta sesión, por autor (también los que no tienen nombre romanizado: null). */
const latinCache = new Map<string, string | null>()

/** Para las pruebas: olvida lo preguntado. */
export function resetAuthorNames(): void {
  latinCache.clear()
}

export async function latinAuthorNames(olKeys: string[], opts: FetchOptions = {}): Promise<Map<string, string>> {
  const all = [...new Set(olKeys.filter((k) => /^OL\d+A$/.test(k)))]
  const out = new Map<string, string>()
  for (const id of all) {
    const known = latinCache.get(id)
    if (known) out.set(id, known)
  }
  // Solo los que no se han preguntado ya (cada búsqueda repetía la consulta).
  const ids = all.filter((id) => !latinCache.has(id))
  if (!ids.length) return out
  const rows = await ask({ kind: 'authorNames', authors: ids.slice(0, 60) }, { persist: true, ...opts })
  for (const r of rows) {
    const id = r.olid?.value
    const name = [r.mul?.value, r.en?.value].find((n): n is string => !!n && isLatinName(n))
    if (id && name && !out.has(id)) out.set(id, name)
  }
  for (const id of ids) latinCache.set(id, out.get(id) ?? null)
  return out
}

export interface SeriesMember {
  workId?: string
  title: string
  /** El título es el español (y no el multilingüe o el inglés). */
  spanish: boolean
  index?: string
}

/** Todos los tomos de una saga en Wikidata, con su número y su id de Open Library (si lo tienen). */
export async function seriesMembers(seriesItem: string, opts: FetchOptions = {}): Promise<SeriesMember[]> {
  if (!/^Q\d+$/.test(seriesItem)) return []
  const rows = await ask({ kind: 'seriesMembers', item: seriesItem }, { persist: true, ...opts })
  const byItem = new Map<string, SeriesMember>()
  for (const r of rows) {
    const w = qid(r.w?.value)
    const title = r.les?.value ?? r.lmul?.value ?? r.len?.value
    if (!w || !title || byItem.has(w)) continue
    byItem.set(w, { workId: r.olid?.value, title, spanish: !!r.les, index: r.n?.value })
  }
  return [...byItem.values()]
}
