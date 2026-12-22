/**
 * Acceso a Open Library, directo desde el navegador (tiene CORS). Solo se
 * envían títulos, autores e ISBN.
 *
 * Open Library es lenta y a veces da errores 5xx: se reintenta con espera
 * creciente. Las respuestas de la importación se guardan en IndexedDB, para
 * que reanudarla no repita consultas.
 */
import { db } from '../db/db'

export const OL = 'https://openlibrary.org'

export class CatalogError extends Error {
  constructor(
    message: string,
    readonly kind: 'offline' | 'server' | 'aborted',
  ) {
    super(message)
  }
}

export interface FetchOptions {
  signal?: AbortSignal
  /** Guardar y reutilizar la respuesta en IndexedDB. */
  persist?: boolean
  /** Antigüedad máxima de lo guardado (30 días por defecto). */
  maxAge?: number
  retries?: number
  /** Leer la respuesta como texto (la BNE responde en XML). */
  text?: boolean
  /** Cabeceras extra (Wikidata pide un Accept concreto). */
  headers?: Record<string, string>
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new CatalogError('Cancelado', 'aborted'))
    })
  })

/**
 * JSON (o texto) de un catálogo: Open Library, Wikidata, Wikipedia o la BNE.
 * null si no existe (404). Con `persist`, la respuesta se guarda en IndexedDB.
 */
export async function olJson<T>(pathOrUrl: string, opts: FetchOptions = {}): Promise<T | null> {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${OL}${pathOrUrl}`
  const maxAge = opts.maxAge ?? 30 * 86_400_000
  if (opts.persist) {
    const hit = await db.http.get(url)
    if (hit && Date.now() - hit.fetchedAt < maxAge) return hit.body as T | null
  }
  const retries = opts.retries ?? 3
  let lastError: CatalogError | null = null
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.signal?.aborted) throw new CatalogError('Cancelado', 'aborted')
    if (attempt) await sleep(1500 * attempt, opts.signal)
    let res: Response
    try {
      const timeout = AbortSignal.timeout(20_000)
      res = await fetch(url, {
        headers: { Accept: 'application/json', ...opts.headers },
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
      })
    } catch (err) {
      if (opts.signal?.aborted) throw new CatalogError('Cancelado', 'aborted')
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new CatalogError('Sin conexión', 'offline')
      }
      lastError = new CatalogError(`No se pudo contactar con Open Library (${(err as Error).name})`, 'server')
      continue
    }
    if (res.status === 404) {
      if (opts.persist) await db.http.put({ url, body: null, fetchedAt: Date.now() })
      return null
    }
    if (res.status === 429 || res.status >= 500) {
      lastError = new CatalogError(`Open Library respondió ${res.status}`, 'server')
      continue
    }
    if (!res.ok) throw new CatalogError(`Open Library respondió ${res.status}`, 'server')
    const body = (opts.text ? await res.text() : await res.json()) as T
    if (opts.persist) await db.http.put({ url, body, fetchedAt: Date.now() })
    return body
  }
  throw lastError ?? new CatalogError('Open Library no responde', 'server')
}

/* ------------------------------------------------------------ tipos crudos */

export interface OLSearchEdition {
  key: string
  title?: string
  language?: string[]
  isbn?: string[]
  publisher?: string[]
  cover_i?: number
  publish_date?: string[]
  number_of_pages_median?: number
}

export interface OLSearchDoc {
  key: string
  title: string
  author_name?: string[]
  author_key?: string[]
  first_publish_year?: number
  edition_count?: number
  cover_i?: number
  subject?: string[]
  editions?: { numFound?: number; docs?: OLSearchEdition[] }
}

export interface OLWork {
  key: string
  title: string
  authors?: { author?: { key: string } }[]
  description?: string | { value: string }
  subjects?: string[]
  covers?: number[]
  first_publish_date?: string
  by_statement?: string
}

export interface OLEdition {
  key: string
  title?: string
  subtitle?: string
  publishers?: string[]
  publish_date?: string
  isbn_13?: string[]
  isbn_10?: string[]
  number_of_pages?: number
  covers?: number[]
  languages?: { key: string }[]
  physical_format?: string
  edition_name?: string
  works?: { key: string }[]
}

export interface OLAuthor {
  remote_ids?: { wikidata?: string }
  name?: string
  personal_name?: string
  fuller_name?: string
  alternate_names?: string[]
}

/** Escapa lo que rompería la sintaxis de búsqueda (Solr). */
export const cleanQuery = (s: string) =>
  s
    .replace(/["\\:()[\]{}^~*?!/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const SEARCH_FIELDS = [
  'key',
  'title',
  'author_name',
  'author_key',
  'first_publish_year',
  'edition_count',
  'cover_i',
  'subject',
  'editions',
  'editions.key',
  'editions.title',
  'editions.language',
  'editions.isbn',
  'editions.publisher',
  'editions.cover_i',
  'editions.publish_date',
].join(',')

/**
 * Búsqueda con `lang=es`: cada obra trae además su edición en español que
 * mejor encaja (para enseñar «El imperio final» y no «The Final Empire»).
 */
export async function searchWorks(q: string, opts: FetchOptions & { limit?: number; offset?: number } = {}) {
  const query = cleanQuery(q)
  const isbn = query.replace(/[-\s]/g, '')
  const params = new URLSearchParams({
    q: /^(97[89])?\d{9}[\dX]$/i.test(isbn) ? `isbn:${isbn}` : query,
    lang: 'es',
    fields: SEARCH_FIELDS,
    limit: String(opts.limit ?? 20),
    offset: String(opts.offset ?? 0),
  })
  const res = await olJson<{ numFound: number; docs: OLSearchDoc[] }>(`/search.json?${params}`, opts)
  return { total: res?.numFound ?? 0, docs: (res?.docs ?? []).filter((d) => d.key && d.title) }
}

/** Varias obras por su id, con los mismos campos que la búsqueda (para completar una saga). */
export async function searchWorksByIds(workIds: string[], opts: FetchOptions = {}) {
  const ids = workIds.filter((id) => /^OL\d+W$/.test(id))
  if (!ids.length) return []
  const params = new URLSearchParams({
    q: `key:(${ids.map((id) => `/works/${id}`).join(' OR ')})`,
    lang: 'es',
    fields: SEARCH_FIELDS,
    limit: String(ids.length),
  })
  const res = await olJson<{ docs: OLSearchDoc[] }>(`/search.json?${params}`, opts)
  return (res?.docs ?? []).filter((d) => d.key && d.title)
}

export const getWork = (workId: string, opts?: FetchOptions) => olJson<OLWork>(`/works/${workId}.json`, opts)
export const getEditionByIsbn = (isbn: string, opts?: FetchOptions) => olJson<OLEdition>(`/isbn/${isbn}.json`, opts)
export const getAuthor = (key: string, opts?: FetchOptions) => olJson<OLAuthor>(`${key}.json`, opts)

/** Todas las ediciones de una obra, paginadas (algunas tienen más de 1.000: Dune daba error sin paginar). */
export async function getEditions(workId: string, opts: FetchOptions & { max?: number } = {}): Promise<OLEdition[]> {
  const all: OLEdition[] = []
  const max = opts.max ?? 1200
  for (let offset = 0; offset < max; offset += 200) {
    const page = await olJson<{ entries?: OLEdition[]; size?: number }>(`/works/${workId}/editions.json?limit=200&offset=${offset}`, opts)
    const entries = page?.entries ?? []
    all.push(...entries)
    if (entries.length < 200) break
  }
  return all
}

export const idOf = (key: string) => key.replace(/^\/(works|books|authors)\//, '')

export const descriptionOf = (d: OLWork['description']) => (typeof d === 'string' ? d : d?.value)

/** Alias con nombre general: sirve para cualquier catálogo, no solo Open Library. */
export const catalogFetch = olJson
