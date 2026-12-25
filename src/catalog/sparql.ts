/**
 * Las consultas a Wikidata, en un solo sitio: las usan la app (src/catalog/wikidata.ts)
 * y el servidor de Incipit cuando Wikidata rechaza al navegador (worker/wikidata.ts,
 * «plan B», decidido con el usuario el 23-12-2026).
 *
 * El servidor no acepta consultas libres: recibe qué tipo de consulta es y sus datos,
 * y la arma con estas mismas funciones. Cada dato se comprueba (ids con su forma,
 * textos y listas acotados): un valor preparado no puede cambiar la consulta, y el
 * servidor no sirve para mandar a Wikidata nada que la app no mande.
 * Módulo puro: sin navegador ni base de datos.
 */

export const SPARQL_URL = 'https://query.wikidata.org/sparql'

/**
 * Cómo se presenta la app a Wikidata (decidido con el usuario el 23-12-2026). Su política
 * pide que los programas se identifiquen con un contacto (https://w.wiki/4wJS): desde el
 * navegador va en la cabecera Api-User-Agent (el User-Agent no se puede cambiar); desde el
 * servidor, en el User-Agent.
 */
export const WIKIDATA_AGENT = 'Incipit/2.0 (https://github.com/jgalilea/incipit)'

export type SparqlRequest =
  /** La obra de Wikidata enlazada a una obra de Open Library (P648). */
  | { kind: 'workByOl'; workId: string }
  /** Las obras de unos autores, con sus títulos (para encontrarla por título si no hay enlace). */
  | { kind: 'worksOfAuthors'; authors: string[] }
  /** Saga, título en español, artículo de la Wikipedia y país de los autores de una obra. */
  | { kind: 'details'; item: string }
  /** Lo mismo para varias obras de Open Library a la vez, por su enlace (completar la biblioteca de 20 en 20). */
  | { kind: 'detailsForWorks'; works: string[] }
  /** Lo mismo para varios elementos de Wikidata (las obras sin enlace, encontradas por autor y título). */
  | { kind: 'detailsForItems'; items: string[] }
  /** El «género» (P136) de varios elementos de Wikidata, con su nombre (completar la biblioteca, de 50 en 50). */
  | { kind: 'genres'; items: string[] }
  /** La saga de varias obras de Open Library a la vez (la lista de Buscar). */
  | { kind: 'seriesForWorks'; works: string[] }
  /** La saga por título y autor, para las obras sin enlace. */
  | { kind: 'seriesByTitle'; pairs: { title: string; author: string }[] }
  /** Los tomos de una saga. */
  | { kind: 'seriesMembers'; item: string }
  /** Nombres romanizados de autores, por su id de Open Library. */
  | { kind: 'authorNames'; authors: string[] }

/** Topes por consulta (los de la app, con margen). */
export const SPARQL_LIMITS = { ids: 60, pairs: 30, text: 300, details: 25, genres: 50 }
/** Filas como mucho de las obras de unos autores: si llegan todas, la lista está cortada. */
export const WORKS_OF_AUTHORS_LIMIT = 4000

const isQid = (v: unknown): v is string => typeof v === 'string' && /^Q\d{1,12}$/.test(v)
const isOlWork = (v: unknown): v is string => typeof v === 'string' && /^OL\d{1,12}W$/.test(v)
const isOlAuthor = (v: unknown): v is string => typeof v === 'string' && /^OL\d{1,12}A$/.test(v)
const list = <T>(v: unknown, ok: (x: unknown) => x is T, max = SPARQL_LIMITS.ids): T[] | null =>
  Array.isArray(v) && v.length > 0 && v.length <= max && v.every(ok) ? v : null
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= SPARQL_LIMITS.text
/** Literal de SPARQL: el escape de JSON vale (comillas, barras y \uXXXX). */
const lit = (s: string) => JSON.stringify(s)

/**
 * Desde 2025 Wikidata guarda muchos nombres una sola vez como etiqueta
 * «multilingüe» (mul) en vez de repetirlos en cada idioma: la saga «Harry
 * Potter» solo tiene esa. Orden: español, multilingüe, inglés.
 */
const SERIES_LABELS = `OPTIONAL { ?s rdfs:label ?ses FILTER(lang(?ses) = "es") }
  OPTIONAL { ?s rdfs:label ?smul FILTER(lang(?smul) = "mul") }
  OPTIONAL { ?s rdfs:label ?sen FILTER(lang(?sen) = "en") }`

/**
 * El país de cada autor (para el resumen): **uno por autor**, el país en el que está hoy su
 * lugar de nacimiento (Asimov → Rusia); si no consta, su nacionalidad. Nunca estados
 * desaparecidos (P576): antes se sumaban todas las nacionalidades, y un autor irlandés daba
 * cinco «países» (Estado Libre Irlandés, Reino Unido de Gran Bretaña e Irlanda…).
 */
const DETAILS_BODY = `OPTIONAL { ?w rdfs:label ?es FILTER(lang(?es) = "es") }
  OPTIONAL { ?w p:P179 ?st . ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
             ${SERIES_LABELS} }
  OPTIONAL { ?wiki schema:about ?w ; schema:isPartOf <https://es.wikipedia.org/> }
  OPTIONAL { ?w wdt:P50 ?a .
    OPTIONAL { ?a wdt:P19 ?place . ?place wdt:P17 ?bc . FILTER NOT EXISTS { ?bc wdt:P576 [] }
               ?bc rdfs:label ?born FILTER(lang(?born) = "es") }
    OPTIONAL { ?a wdt:P27 ?cc . FILTER NOT EXISTS { ?cc wdt:P576 [] }
               ?cc rdfs:label ?citizen FILTER(lang(?citizen) = "es") } }`
const DETAILS = (item: string) => `SELECT ?w ?es ?s ?ses ?smul ?sen ?n ?wiki ?a ?born ?citizen WHERE {
  VALUES ?w { wd:${item} }
  ${DETAILS_BODY}
}`
/** Por varios elementos de Wikidata a la vez. */
const DETAILS_FOR_ITEMS = (items: string[]) => `SELECT ?w ?es ?s ?ses ?smul ?sen ?n ?wiki ?a ?born ?citizen WHERE {
  VALUES ?w { ${items.map((q) => `wd:${q}`).join(' ')} }
  ${DETAILS_BODY}
}`
/** Por varias obras de Open Library: la misma consulta, con ?olid para saber de cuál es cada fila. */
const DETAILS_FOR_WORKS = (works: string[]) => `SELECT ?olid ?w ?es ?s ?ses ?smul ?sen ?n ?wiki ?a ?born ?citizen WHERE {
  VALUES ?olid { ${works.map((id) => `"${id}"`).join(' ')} }
  ?w wdt:P648 ?olid .
  ${DETAILS_BODY}
}`

/** La consulta de una petición, o null si algún dato no vale. */
export function buildSparql(req: unknown): string | null {
  if (!req || typeof req !== 'object') return null
  const r = req as Record<string, unknown>
  switch (r.kind) {
    case 'workByOl':
      return isOlWork(r.workId) ? `SELECT ?w WHERE { ?w wdt:P648 "${r.workId}" } LIMIT 1` : null
    case 'worksOfAuthors': {
      const authors = list(r.authors, isQid, 10)
      return authors
        ? `SELECT ?a ?w ?l WHERE { VALUES ?a { ${authors.map((q) => `wd:${q}`).join(' ')} } ?w wdt:P50 ?a . ?w rdfs:label ?l
       FILTER(lang(?l) IN ("es","en","fr","de","it","pt","ja","ru")) } LIMIT ${WORKS_OF_AUTHORS_LIMIT}`
        : null
    }
    case 'details':
      return isQid(r.item) ? DETAILS(r.item) : null
    case 'detailsForItems': {
      const items = list(r.items, isQid, SPARQL_LIMITS.details)
      return items ? DETAILS_FOR_ITEMS(items) : null
    }
    case 'genres': {
      const items = list(r.items, isQid, SPARQL_LIMITS.genres)
      return items
        ? `SELECT ?w ?es ?en ?mul WHERE {
      VALUES ?w { ${items.map((q) => `wd:${q}`).join(' ')} }
      ?w wdt:P136 ?g .
      OPTIONAL { ?g rdfs:label ?es FILTER(lang(?es) = "es") }
      OPTIONAL { ?g rdfs:label ?en FILTER(lang(?en) = "en") }
      OPTIONAL { ?g rdfs:label ?mul FILTER(lang(?mul) = "mul") } }`
        : null
    }
    case 'detailsForWorks': {
      const works = list(r.works, isOlWork, SPARQL_LIMITS.details)
      return works ? DETAILS_FOR_WORKS(works) : null
    }
    case 'seriesForWorks': {
      const works = list(r.works, isOlWork)
      return works
        ? `SELECT ?olid ?s ?ses ?smul ?sen ?n WHERE {
      VALUES ?olid { ${works.map((id) => `"${id}"`).join(' ')} }
      ?w wdt:P648 ?olid ; p:P179 ?st . ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
      ${SERIES_LABELS} }`
        : null
    }
    case 'seriesByTitle': {
      const pairs = list(
        r.pairs,
        (p): p is { title: string; author: string } =>
          !!p && typeof p === 'object' && text((p as { title?: unknown }).title) && text((p as { author?: unknown }).author),
        SPARQL_LIMITS.pairs,
      )
      return pairs
        ? `SELECT DISTINCT ?t ?au ?s ?ses ?smul ?sen ?n WHERE {
            VALUES (?t ?au) { ${pairs.flatMap((p) => ['es', 'mul', 'en'].map((l) => `(${lit(p.title)}@${l} ${lit(p.author)})`)).join(' ')} }
            ?w rdfs:label ?t ; wdt:P50 ?a ; p:P179 ?st . ?a rdfs:label ?al . FILTER(LCASE(STR(?al)) = ?au)
            ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
            ${SERIES_LABELS} }`
        : null
    }
    case 'seriesMembers':
      return isQid(r.item)
        ? `SELECT DISTINCT ?w ?olid ?n ?les ?lmul ?len WHERE {
      ?w p:P179 ?st . ?st ps:P179 wd:${r.item} . OPTIONAL { ?st pq:P1545 ?n } OPTIONAL { ?w wdt:P648 ?olid }
      OPTIONAL { ?w rdfs:label ?les FILTER(lang(?les) = "es") }
      OPTIONAL { ?w rdfs:label ?lmul FILTER(lang(?lmul) = "mul") }
      OPTIONAL { ?w rdfs:label ?len FILTER(lang(?len) = "en") } } LIMIT 1000`
        : null
    case 'authorNames': {
      const authors = list(r.authors, isOlAuthor)
      return authors
        ? `SELECT ?olid ?mul ?en WHERE {
      VALUES ?olid { ${authors.map((id) => `"${id}"`).join(' ')} } ?a wdt:P648 ?olid .
      OPTIONAL { ?a rdfs:label ?mul FILTER(lang(?mul) = "mul") }
      OPTIONAL { ?a rdfs:label ?en FILTER(lang(?en) = "en") } }`
        : null
    }
    default:
      return null
  }
}

/** La dirección de una consulta (los espacios, comprimidos: así es más corta y la caché la reconoce). */
export function sparqlUrl(query: string): string {
  return `${SPARQL_URL}?format=json&query=${encodeURIComponent(query.replace(/\s+/g, ' ').trim())}`
}
