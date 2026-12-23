/**
 * Wikidata: lo que Open Library no tiene bien. Medido con la biblioteca real
 * (analisis.md §9): cubre el 82 % de las obras.
 *  - Saga y número de tomo, con el nombre de la saga en español si existe.
 *  - Título de la obra en español.
 *  - País del autor (lo necesita el resumen anual).
 *  - Su artículo de la Wikipedia en español (sinopsis en español).
 *
 * Se llega a la obra por su «Open Library ID» (P648) y, si no lo tiene, por el
 * autor (Open Library guarda a menudo su id de Wikidata) y el título.
 * Solo se envían ids de Open Library y de Wikidata.
 */
import { catalogFetch, type FetchOptions } from './openLibrary'
import { normalize } from './text'
import { isLatinName } from '../lib/names'

const SPARQL = 'https://query.wikidata.org/sparql'

/**
 * Cómo se presenta la app a Wikidata (decidido con el usuario el 23-12-2026). Su política
 * pide que los programas se identifiquen con un contacto (https://w.wiki/4wJS), y desde el
 * navegador se hace con esta cabecera (el User-Agent no se puede cambiar). Wikimedia llegó
 * a bloquear el Brave del ordenador del usuario por «tráfico automático».
 */
export const WIKIDATA_AGENT = 'Incipit/2.0 (https://github.com/jgalilea/incipit)'

interface Binding {
  [k: string]: { value: string } | undefined
}

async function sparql(query: string, opts: FetchOptions): Promise<Binding[]> {
  const url = `${SPARQL}?format=json&query=${encodeURIComponent(query.replace(/\s+/g, ' ').trim())}`
  const res = await catalogFetch<{ results: { bindings: Binding[] } }>(url, {
    ...opts,
    headers: { Accept: 'application/sparql-results+json', 'Api-User-Agent': WIKIDATA_AGENT },
  })
  return res?.results.bindings ?? []
}

const qid = (uri?: string) => uri?.split('/').pop()

export interface WikidataSeries {
  item: string
  name: string
  /** Nombre en español (si no, el inglés). */
  spanish: boolean
  index?: string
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
const SERIES_LABELS = `OPTIONAL { ?s rdfs:label ?ses FILTER(lang(?ses) = "es") }
  OPTIONAL { ?s rdfs:label ?smul FILTER(lang(?smul) = "mul") }
  OPTIONAL { ?s rdfs:label ?sen FILTER(lang(?sen) = "en") }`

/** Nombre de la saga de una fila; la multilingüe vale como española (es el mismo nombre en todos). */
function seriesName(r: Binding): { name: string; spanish: boolean } | null {
  const name = r.ses?.value ?? r.smul?.value ?? r.sen?.value
  return name ? { name, spanish: !!(r.ses ?? r.smul) } : null
}

/**
 * El país de cada autor (para el resumen): **uno por autor**, el país en el que está hoy su
 * lugar de nacimiento (Asimov → Rusia); si no consta, su nacionalidad. Nunca estados
 * desaparecidos (P576): antes se sumaban todas las nacionalidades, y un autor irlandés daba
 * cinco «países» (Estado Libre Irlandés, Reino Unido de Gran Bretaña e Irlanda…).
 */
const DETAILS = (values: string) => `SELECT ?w ?es ?s ?ses ?smul ?sen ?n ?wiki ?a ?born ?citizen WHERE {
  VALUES ?w { ${values} }
  OPTIONAL { ?w rdfs:label ?es FILTER(lang(?es) = "es") }
  OPTIONAL { ?w p:P179 ?st . ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
             ${SERIES_LABELS} }
  OPTIONAL { ?wiki schema:about ?w ; schema:isPartOf <https://es.wikipedia.org/> }
  OPTIONAL { ?w wdt:P50 ?a .
    OPTIONAL { ?a wdt:P19 ?place . ?place wdt:P17 ?bc . FILTER NOT EXISTS { ?bc wdt:P576 [] }
               ?bc rdfs:label ?born FILTER(lang(?born) = "es") }
    OPTIONAL { ?a wdt:P27 ?cc . FILTER NOT EXISTS { ?cc wdt:P576 [] }
               ?cc rdfs:label ?citizen FILTER(lang(?citizen) = "es") } }
}`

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
    if (s && label && !series.has(s)) series.set(s, { item: s, ...label, index: r.n?.value })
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
): Promise<WikidataInfo | null> {
  const o: FetchOptions = { persist: true, retries: 2, ...opts }
  // Ids comprobados antes de meterlos en la consulta: los de autor vienen de Open Library (editable
  // por cualquiera) y un valor preparado podría cambiar la consulta y meter datos falsos.
  if (!/^OL\d+W$/.test(workId)) return null
  authorQids = authorQids.filter((q) => /^Q\d+$/.test(q))
  let item = qid((await sparql(`SELECT ?w WHERE { ?w wdt:P648 "${workId}" } LIMIT 1`, o))[0]?.w?.value)
  if (!item && authorQids.length) {
    const wanted = new Set(titles.map(normalize).filter(Boolean))
    const rows = await sparql(
      `SELECT ?w ?l WHERE { VALUES ?a { ${authorQids.map((q) => `wd:${q}`).join(' ')} } ?w wdt:P50 ?a . ?w rdfs:label ?l
       FILTER(lang(?l) IN ("es","en","fr","de","it","pt","ja","ru")) }`,
      o,
    )
    item = qid(rows.find((r) => wanted.has(normalize(r.l?.value ?? '')))?.w?.value)
  }
  if (!item || !/^Q\d+$/.test(item)) return null
  return parseDetails(await sparql(DETAILS(`wd:${item}`), o))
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
  const rows = await sparql(
    `SELECT ?olid ?s ?ses ?smul ?sen ?n WHERE {
      VALUES ?olid { ${ids.map((id) => `"${id}"`).join(' ')} }
      ?w wdt:P648 ?olid ; p:P179 ?st . ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
      ${SERIES_LABELS} }`,
    // Cada búsqueda da una consulta distinta: guardarla solo llenaría la caché.
    opts,
  )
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
  )
  if (!pairs.length) return out
  const lit = (s: string) => JSON.stringify(s)
  // En trozos: con 20 resultados, una sola consulta por GET podía pasar de 8 KB y que la rechazaran.
  const chunks: (typeof pairs)[] = []
  for (let i = 0; i < pairs.length; i += 25) chunks.push(pairs.slice(i, i + 25))
  const rows = (
    await Promise.all(
      chunks.map((chunk) =>
        sparql(
          `SELECT DISTINCT ?t ?au ?s ?ses ?smul ?sen ?n WHERE {
            VALUES (?t ?au) { ${chunk.flatMap((p) => ['es', 'mul', 'en'].map((l) => `(${lit(p.title)}@${l} ${lit(p.author)})`)).join(' ')} }
            ?w rdfs:label ?t ; wdt:P50 ?a ; p:P179 ?st . ?a rdfs:label ?al . FILTER(LCASE(STR(?al)) = ?au)
            ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
            ${SERIES_LABELS} }`,
          opts,
        ),
      ),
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
export async function latinAuthorNames(olKeys: string[], opts: FetchOptions = {}): Promise<Map<string, string>> {
  const ids = [...new Set(olKeys.filter((k) => /^OL\d+A$/.test(k)))]
  const out = new Map<string, string>()
  if (!ids.length) return out
  const rows = await sparql(
    `SELECT ?olid ?mul ?en WHERE {
      VALUES ?olid { ${ids.map((id) => `"${id}"`).join(' ')} } ?a wdt:P648 ?olid .
      OPTIONAL { ?a rdfs:label ?mul FILTER(lang(?mul) = "mul") }
      OPTIONAL { ?a rdfs:label ?en FILTER(lang(?en) = "en") } }`,
    { persist: true, ...opts },
  )
  for (const r of rows) {
    const id = r.olid?.value
    const name = [r.mul?.value, r.en?.value].find((n): n is string => !!n && isLatinName(n))
    if (id && name && !out.has(id)) out.set(id, name)
  }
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
  const rows = await sparql(
    `SELECT DISTINCT ?w ?olid ?n ?les ?lmul ?len WHERE {
      ?w p:P179 ?st . ?st ps:P179 wd:${seriesItem} . OPTIONAL { ?st pq:P1545 ?n } OPTIONAL { ?w wdt:P648 ?olid }
      OPTIONAL { ?w rdfs:label ?les FILTER(lang(?les) = "es") }
      OPTIONAL { ?w rdfs:label ?lmul FILTER(lang(?lmul) = "mul") }
      OPTIONAL { ?w rdfs:label ?len FILTER(lang(?len) = "en") } }`,
    { persist: true, ...opts },
  )
  const byItem = new Map<string, SeriesMember>()
  for (const r of rows) {
    const w = qid(r.w?.value)
    const title = r.les?.value ?? r.lmul?.value ?? r.len?.value
    if (!w || !title || byItem.has(w)) continue
    byItem.set(w, { workId: r.olid?.value, title, spanish: !!r.les, index: r.n?.value })
  }
  return [...byItem.values()]
}
