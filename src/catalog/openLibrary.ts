/**
 * Acceso a Open Library, directo desde el navegador (tiene CORS). Solo se
 * envían títulos, autores e ISBN.
 *
 * Open Library es lenta y a veces da errores 5xx: se reintenta con espera
 * creciente. Las respuestas de la importación se guardan en IndexedDB, para
 * que reanudarla no repita consultas.
 */
import { db } from '../db/db'
import type { GenreId } from '../lib/genres'
import { themeSearch } from './themes'

export const OL = 'https://openlibrary.org'

export class CatalogError extends Error {
  constructor(
    message: string,
    readonly kind: 'offline' | 'server' | 'aborted',
    /** Código HTTP de la respuesta; 0 si no hubo respuesta legible (sin red, o un rechazo sin CORS). */
    readonly status?: number,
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
  /** Lo que se guarda y se devuelve de una respuesta correcta, para no arrastrar lo que no se usa. */
  trim?: (body: unknown) => unknown
  /** Cabeceras extra (Wikidata pide un Accept concreto). */
  headers?: Record<string, string>
  /**
   * Tarea de fondo (completar la biblioteca, emparejar una importación): deja siempre un
   * hueco libre por sitio para lo que pide el usuario (Buscar, la ficha previa) y, si el
   * sitio pide calma (429), espera lo que diga antes de volver.
   */
  background?: boolean
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t)
      reject(new CatalogError('Cancelado', 'aborted'))
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })

/** Los únicos sitios a los que se pide nada (los mismos que permite la CSP). */
const HOSTS: Record<string, { name: string; max: number; backgroundGap?: number }> = {
  'openlibrary.org': { name: 'Open Library', max: 4 },
  'covers.openlibrary.org': { name: 'Open Library', max: 4 },
  // Lo de fondo, como mucho una consulta cada 3 s: Wikimedia llegó a bloquear el Brave del usuario
  // por «tráfico automático» (23-12-2026) y pidió limitarlo al máximo (24-12-2026).
  'query.wikidata.org': { name: 'Wikidata', max: 2, backgroundGap: 3000 },
  'es.wikipedia.org': { name: 'Wikipedia', max: 2 },
  'catalogo.bne.es': { name: 'la BNE', max: 2 },
}

/**
 * Peticiones a la vez por sitio: con bibliotecas grandes, la cola, el
 * enriquecimiento y la precarga juntos encadenaban errores 429 de Open Library.
 *
 * Lo de fondo usa como mucho todos los huecos menos uno, y al quedar uno libre
 * pasa antes lo que pide el usuario: si no, con la cola completando la biblioteca
 * (dos a la vez contra Wikidata), las sagas de Buscar esperaban detrás (lo vio el
 * usuario en el ordenador el 23-12-2026).
 */
const running = new Map<string, number>()
const waiting = new Map<string, { background: boolean; go: () => void }[]>()
/** Hasta cuándo no se manda nada de fondo a un sitio (lo pidió con un 429). */
const cooldown = new Map<string, number>()
/** Cuándo salió la última petición de fondo a cada sitio (para el hueco mínimo entre ellas). */
const lastBackground = new Map<string, number>()

/**
 * La página se va (recarga, otra dirección): el navegador corta lo que esté en marcha y fetch falla igual
 * que con un rechazo sin CORS. No es un rechazo, es cancelar: si no, Wikidata quedaba una hora como «rechaza
 * a este navegador» (tercera revisión independiente, 24-12-2026).
 */
let leaving = false
let leavingTimer: ReturnType<typeof setTimeout> | undefined
export function setLeaving(v: boolean): void {
  leaving = v
  clearTimeout(leavingTimer)
  // Si al final la página no se va (se canceló la navegación), vuelve a la normalidad.
  if (v) leavingTimer = setTimeout(() => (leaving = false), 30_000)
}
if (typeof window !== 'undefined') {
  // beforeunload llega antes de que el navegador corte nada (con pagehide ya llegaba tarde); no impide la
  // caché de ida y vuelta (bfcache), al contrario que unload.
  window.addEventListener('beforeunload', () => setLeaving(true))
  window.addEventListener('pagehide', () => setLeaving(true))
  window.addEventListener('pageshow', () => setLeaving(false))
}

const limitFor = (host: string, background: boolean) => {
  const max = HOSTS[host]?.max ?? 2
  return background ? Math.max(1, max - 1) : max
}

/** Espera turno en la cola del sitio; si se cancela, sale de la cola sin tomarlo. */
function waitTurn(host: string, background: boolean, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(new CatalogError('Cancelado', 'aborted'))
  return new Promise<void>((resolve, reject) => {
    const turn = {
      background,
      go: () => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      },
    }
    const onAbort = () => {
      waiting.set(
        host,
        (waiting.get(host) ?? []).filter((w) => w !== turn),
      )
      reject(new CatalogError('Cancelado', 'aborted'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
    waiting.set(host, [...(waiting.get(host) ?? []), turn])
  })
}

async function slot(host: string, background = false, signal?: AbortSignal): Promise<() => void> {
  // Por qué petición ya se esperó el hueco: si la hora del sistema se para o retrocede, no se espera sin fin.
  let waited: number | undefined
  for (;;) {
    const last = lastBackground.get(host)
    const gap = background && last !== waited ? (last ?? 0) + (HOSTS[host]?.backgroundGap ?? 0) : 0
    const pause = background ? Math.max(cooldown.get(host) ?? 0, gap) - Date.now() : 0
    if (pause > 0) {
      await sleep(pause, signal)
      waited = last
    } else if ((running.get(host) ?? 0) < limitFor(host, background)) break
    else await waitTurn(host, background, signal)
  }
  if (background) lastBackground.set(host, Date.now())
  running.set(host, (running.get(host) ?? 0) + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    running.set(host, (running.get(host) ?? 1) - 1)
    // Primero lo que espera el usuario; si no hay, lo de fondo, por orden.
    const list = waiting.get(host) ?? []
    const i = list.findIndex((w) => !w.background)
    const next = i >= 0 ? list.splice(i, 1)[0] : list.shift()
    next?.go()
  }
}

/**
 * Lo respondido hace poco, solo en memoria: volver atrás a una búsqueda no la repite. Guarda y entrega
 * copias (quien la recibe puede cambiarla sin tocar lo guardado) y solo respuestas correctas: los errores
 * no se apuntan.
 */
export function memoryCache<T>(max = 20, maxAge = 10 * 60_000) {
  const entries = new Map<string, { at: number; value: T }>()
  const cache = {
    get(key: string): T | undefined {
      const hit = entries.get(key)
      if (!hit) return undefined
      entries.delete(key)
      if (Date.now() - hit.at >= maxAge) return undefined
      // Al final de la cola: se van las que hace más que no se usan.
      entries.set(key, hit)
      return structuredClone(hit.value)
    },
    set(key: string, value: T): void {
      entries.delete(key)
      entries.set(key, { at: Date.now(), value: structuredClone(value) })
      if (entries.size > max) entries.delete(entries.keys().next().value!)
    },
    clear: () => entries.clear(),
  }
  return cache
}

/** Las últimas búsquedas de Buscar. */
const searches = memoryCache<{ numFound: number; docs: OLSearchDoc[] }>()

/** Para las pruebas: vacía las colas, las esperas por sitio y lo recordado. */
export function resetSlots(): void {
  running.clear()
  waiting.clear()
  cooldown.clear()
  lastBackground.clear()
  inFlight.clear()
  searches.clear()
  setLeaving(false)
}

/** Dirección completa y comprobada: solo https y solo los sitios de la lista (nada armado con datos externos raros). */
export function catalogUrl(pathOrUrl: string): URL {
  let url: URL
  try {
    url = new URL(pathOrUrl.startsWith('/') && !pathOrUrl.startsWith('//') ? `${OL}${pathOrUrl}` : pathOrUrl)
  } catch {
    throw new CatalogError('Dirección no válida', 'server')
  }
  if (url.protocol !== 'https:' || !HOSTS[url.hostname]) throw new CatalogError(`Sitio no permitido: ${url.hostname}`, 'server')
  return url
}

/** Peticiones iguales en vuelo: se comparten (la ficha previa pedía la misma obra tres veces a la vez). */
const inFlight = new Map<string, { promise: Promise<unknown>; ctrl: AbortController; waiting: number }>()

/**
 * JSON (o texto) de un catálogo: Open Library, Wikidata, Wikipedia o la BNE.
 * null si no existe (404). Con `persist`, la respuesta se guarda en IndexedDB.
 */
export async function olJson<T>(pathOrUrl: string, opts: FetchOptions = {}): Promise<T | null> {
  const url = catalogUrl(pathOrUrl).href
  const maxAge = opts.maxAge ?? 30 * 86_400_000
  if (opts.persist) {
    const hit = await db.http.get(url)
    if (hit && Date.now() - hit.fetchedAt < maxAge) return hit.body as T | null
  }
  // Las peticiones iguales que ya están en marcha se comparten, pero lo del usuario nunca se suma a una de
  // fondo (heredaría sus esperas). Quien la cancela deja de esperarla; si ya no la espera nadie, se cancela
  // también la petición (no sale, o deja su turno): si no, las búsquedas abandonadas seguían gastando
  // consultas y turnos (segunda revisión independiente, 24-12-2026).
  const key = `${opts.text ? 't' : 'j'}|${opts.persist ? 'p' : ''}|${opts.background ? 'b' : ''}|${url}`
  let shared = inFlight.get(key)
  if (!shared) {
    const ctrl = new AbortController()
    const entry = { ctrl, waiting: 0, promise: Promise.resolve() as Promise<unknown> }
    entry.promise = request<T>(url, { ...opts, signal: ctrl.signal }).finally(() => {
      if (inFlight.get(key) === entry) inFlight.delete(key)
    })
    inFlight.set(key, entry)
    shared = entry
  }
  const entry = shared
  entry.waiting++
  if (!opts.signal) return entry.promise as Promise<T | null>
  return untilAborted(entry.promise as Promise<T | null>, opts.signal, () => {
    if (--entry.waiting === 0) {
      entry.ctrl.abort()
      if (inFlight.get(key) === entry) inFlight.delete(key)
    }
  })
}

/** La promesa, o un error «Cancelado» en cuanto se cancele la señal (y entonces avisa con `onAbort`). */
function untilAborted<T>(p: Promise<T>, signal: AbortSignal, abandoned: () => void = () => undefined): Promise<T> {
  if (signal.aborted) {
    p.catch(() => undefined)
    abandoned()
    return Promise.reject(new CatalogError('Cancelado', 'aborted'))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      abandoned()
      reject(new CatalogError('Cancelado', 'aborted'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

async function request<T>(url: string, opts: FetchOptions): Promise<T | null> {
  const host = new URL(url).hostname
  const site = HOSTS[host]?.name ?? host
  const retries = opts.retries ?? 3
  let lastError: CatalogError | null = null
  let wait = 0
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (opts.signal?.aborted) throw new CatalogError('Cancelado', 'aborted')
    if (attempt) await sleep(wait || 1500 * attempt, opts.signal)
    wait = 0
    let res: Response
    const release = await slot(host, opts.background, opts.signal)
    try {
      const timeout = AbortSignal.timeout(20_000)
      res = await fetch(url, {
        headers: { Accept: 'application/json', ...opts.headers },
        signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
      })
    } catch (err) {
      release()
      if (opts.signal?.aborted || leaving) throw new CatalogError('Cancelado', 'aborted')
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new CatalogError('Sin conexión', 'offline')
      }
      // Sin respuesta a tiempo es que va lenta (como un 504), no un rechazo: no manda lo del usuario al servidor.
      lastError =
        (err as Error).name === 'TimeoutError'
          ? new CatalogError(`${site} no respondió a tiempo`, 'server', 504)
          : new CatalogError(`No se pudo contactar con ${site} (${(err as Error).name})`, 'server', 0)
      // Con conexión, un «no se pudo contactar» suele ser un rechazo del sitio sin cabeceras de CORS
      // (así llegan los 403 y 429 de Wikimedia: el navegador no deja ver ni el código). Insistir lo
      // alarga: lo de fondo para un rato con ese sitio, y lo del usuario lo intenta una vez más como mucho.
      cooldown.set(host, Math.max(cooldown.get(host) ?? 0, Date.now() + 60_000))
      if (!opts.background && attempt >= 1) break
      continue
    }
    try {
      if (res.status === 404) {
        if (opts.persist) await db.http.put({ url, body: null, fetchedAt: Date.now() })
        return null
      }
      if (res.status === 429 || res.status >= 500) {
        // Si el servidor dice cuánto esperar, se le hace caso (con un tope de 30 s).
        const after = Number(res.headers.get('Retry-After'))
        if (Number.isFinite(after) && after > 0) wait = Math.min(30, after) * 1000
        // Un 429 es «demasiadas»: lo de fondo para un rato con ese sitio (lo del usuario sigue con sus reintentos).
        if (res.status === 429) cooldown.set(host, Math.max(cooldown.get(host) ?? 0, Date.now() + (wait || 5000)))
        lastError = new CatalogError(`${site} respondió ${res.status}`, 'server', res.status)
        continue
      }
      if (!res.ok) throw new CatalogError(`${site} respondió ${res.status}`, 'server', res.status)
      let body: T
      try {
        body = (opts.text ? await res.text() : await res.json()) as T
        if (opts.trim) body = opts.trim(body) as T
      } catch {
        // Un 200 con HTML (página de error, portal cautivo): ni se usa ni se guarda.
        lastError = new CatalogError(`${site} devolvió una respuesta que no se entiende`, 'server')
        continue
      }
      if (opts.persist) await db.http.put({ url, body, fetchedAt: Date.now() })
      return body
    } finally {
      release()
    }
  }
  throw lastError ?? new CatalogError(`${site} no responde`, 'server')
}

/** Borra lo guardado hace más de 30 días (la caché de respuestas no crecía nunca a la baja). */
export async function trimHttpCache(maxAge = 30 * 86_400_000): Promise<number> {
  return db.http
    .where('fetchedAt')
    .below(Date.now() - maxAge)
    .delete()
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
  /** Sagas o colecciones de la editorial, a mano («Tales of the Otori, #1», «Booket»). */
  series?: string[]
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
  const url = `/search.json?${params}`
  // Con `persist` (la importación) ya se guarda en IndexedDB.
  let res = opts.persist ? undefined : searches.get(url)
  if (!res) {
    res = (await olJson<{ numFound: number; docs: OLSearchDoc[] }>(url, opts)) ?? undefined
    if (res && !opts.persist) searches.set(url, res)
  }
  return { total: res?.numFound ?? 0, docs: (res?.docs ?? []).filter((d) => d.key && d.title) }
}

/** Libros por petición al explorar un tema (muchos se descartan después: src/catalog/themes.ts). */
export const EXPLORE_PAGE = 40

/**
 * Explorar por temática: los libros más leídos (según Open Library) de un género con edición en
 * español. Aparte de `searchWorks`, que limpia el texto y quitaría los «:» y las comillas; aquí la
 * consulta solo lleva los temas fijos de ese género.
 */
export async function exploreWorks(genre: GenreId, opts: FetchOptions & { offset?: number } = {}) {
  const subjects = themeSearch(genre)
  if (!subjects) return { total: 0, count: 0, docs: [] as OLSearchDoc[] }
  const params = new URLSearchParams({
    q: `${subjects} language:spa`,
    sort: 'readinglog',
    lang: 'es',
    // Los temas solo hacen falta aquí (themes.ts descarta con ellos) y pesan mucho.
    fields: `${SEARCH_FIELDS},subject`,
    limit: String(EXPLORE_PAGE),
    offset: String(opts.offset ?? 0),
  })
  const res = await olJson<{ numFound: number; docs: OLSearchDoc[] }>(`/search.json?${params}`, opts)
  const docs = res?.docs ?? []
  // `count`: cuántos devolvió el servidor, para pedir desde ahí la página siguiente.
  return { total: res?.numFound ?? 0, count: docs.length, docs: docs.filter((d) => d.key && d.title) }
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

/*
 * Los ids salen de Open Library (editable por cualquiera), de copias importadas o de altas a mano:
 * se comprueba su forma antes de meterlos en una dirección. Uno raro cuenta como «no está».
 */
export const isWorkId = (id: unknown): id is string => typeof id === 'string' && /^OL\d+W$/.test(id)
export const isAuthorKey = (key: unknown): key is string => typeof key === 'string' && /^\/authors\/OL\d+A$/.test(key)
export const isIsbn = (isbn: unknown): isbn is string => typeof isbn === 'string' && /^(\d{9}[\dX]|\d{13})$/.test(isbn)

export const getWork = async (workId: string, opts?: FetchOptions) =>
  isWorkId(workId) ? olJson<OLWork>(`/works/${workId}.json`, opts) : null
export const getEditionByIsbn = async (isbn: string, opts?: FetchOptions) =>
  isIsbn(isbn) ? olJson<OLEdition>(`/isbn/${isbn}.json`, opts) : null
export const getAuthor = async (key: string, opts?: FetchOptions) => (isAuthorKey(key) ? olJson<OLAuthor>(`${key}.json`, opts) : null)

/**
 * Lo que la app lee de una edición (el tipo obliga a que estén todos los campos de `OLEdition`). Open
 * Library manda mucho más (índice, fuentes, clasificaciones…): sin ello, lo guardado ocupa un tercio.
 */
const EDITION_FIELDS = Object.keys({
  key: true,
  title: true,
  subtitle: true,
  publishers: true,
  publish_date: true,
  isbn_13: true,
  isbn_10: true,
  number_of_pages: true,
  covers: true,
  languages: true,
  physical_format: true,
  edition_name: true,
  series: true,
  works: true,
} satisfies Record<keyof OLEdition, true>) as (keyof OLEdition)[]

type EditionPage = { entries?: OLEdition[]; size?: number }

export function trimEditions(body: unknown): EditionPage {
  const page = (body ?? {}) as EditionPage
  if (!Array.isArray(page.entries)) return page
  return {
    size: page.size,
    entries: page.entries.map(
      (e) => Object.fromEntries(EDITION_FIELDS.filter((k) => e?.[k] !== undefined).map((k) => [k, e[k]])) as unknown as OLEdition,
    ),
  }
}

/** Todas las ediciones de una obra, paginadas (algunas tienen más de 1.000: Dune daba error sin paginar). */
export async function getEditions(workId: string, opts: FetchOptions & { max?: number } = {}): Promise<OLEdition[]> {
  const all: OLEdition[] = []
  if (!isWorkId(workId)) return all
  const max = opts.max ?? 1200
  for (let offset = 0; offset < max; offset += 200) {
    const page = await olJson<EditionPage>(`/works/${workId}/editions.json?limit=200&offset=${offset}`, { ...opts, trim: trimEditions })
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
