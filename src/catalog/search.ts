/**
 * Búsqueda para la interfaz y alta de un libro desde el catálogo.
 */
import { addBook, updateBook } from '../db/repo'
import { db } from '../db/db'
import { loadSettings } from '../db/settings'
import type { Book, IsoDate, Status } from '../lib/model'
import { applyMatch, editionFields } from './apply'
import { enrichBook } from './enrich'
import { checkCover } from './covers'
import { themeKeeps } from './themes'
import { originalLanguage, pickMainEdition, toEdition, writtenLanguage, type Candidate } from './edition'
import type { MatchResult } from './match'
import { exploreWorks, getAuthor, getEditions, getWork, idOf, searchWorks, searchWorksByIds, type FetchOptions, type OLSearchDoc } from './openLibrary'
import { cleanTitle, splitTitle } from './text'
import { romanize } from './authors'
import { isLatinName } from '../lib/names'
import type { GenreId } from '../lib/genres'

export interface SearchHit {
  workId: string
  title: string
  authors: string[]
  /** Claves de Open Library de los autores, en el mismo orden (para romanizar sus nombres). */
  authorKeys?: string[]
  year?: number
  coverId?: number
  editions: number
  isbn?: string
}

/** Un resultado de búsqueda, con el título y la portada de su edición en español si la hay. */
export function toHit(d: OLSearchDoc): SearchHit {
  const es = d.editions?.docs?.[0]
  return {
    workId: idOf(d.key),
    title: splitTitle(cleanTitle(es?.title ?? d.title)).title || d.title,
    authors: d.author_name ?? [],
    authorKeys: d.author_key,
    year: d.first_publish_year,
    coverId: es?.cover_i ?? d.cover_i,
    editions: d.edition_count ?? 0,
    isbn: es?.isbn?.find((i) => i.length === 13) ?? es?.isbn?.[0],
  }
}

/** Obras concretas como resultados de búsqueda (los tomos de una saga que la búsqueda no devolvió). */
export async function hitsByIds(workIds: string[], opts: FetchOptions = {}): Promise<SearchHit[]> {
  return (await searchWorksByIds(workIds, opts)).map(toHit)
}

/**
 * Los resultados con los autores en alfabeto latino (Open Library da «Лев Толстой»):
 * una consulta a Wikidata para todos, y solo si alguno lo necesita. Devuelve solo
 * los que cambian.
 */
export async function romanizeHits(hits: SearchHit[], opts: FetchOptions = {}): Promise<SearchHit[]> {
  const pending = hits.filter((h) => h.authors.some((a) => !isLatinName(a)))
  if (!pending.length) return []
  const entries = pending.flatMap((h) => h.authors.map((name, i) => ({ name, key: h.authorKeys?.[i] })))
  // Cada búsqueda trae autores distintos: guardar la respuesta solo llenaría la caché.
  const names = await romanize(entries, { persist: false, ...opts })
  let at = 0
  return pending
    .map((h) => {
      const authors = names.slice(at, (at += h.authors.length))
      return authors.some((a, i) => a !== h.authors[i]) ? { ...h, authors } : null
    })
    .filter((h): h is SearchHit => !!h)
}

/** Con menos de estos libros nuevos, se pide la página siguiente sin que haga falta tocar nada… */
export const EXPLORE_MIN = 12
/** …pero nunca más de estas peticiones por toque. */
export const EXPLORE_REQUESTS = 3

export interface Explored {
  hits: SearchHit[]
  /** Desde dónde pedir la próxima vez: según lo que devolvió el servidor, no según lo que se quedó. */
  offset: number
  /** El servidor ya no tiene más. */
  done: boolean
}

/**
 * Los siguientes libros de un tema desde `offset`, ya filtrados (themes.ts) y sin los de `skip`
 * (Open Library repite a veces una obra entre páginas). Si una petición posterior falla pero ya
 * hay algo, se devuelve eso.
 */
export async function explore(
  genre: GenreId,
  opts: FetchOptions & { offset?: number; skip?: Iterable<string> } = {},
): Promise<Explored> {
  const have = new Set(opts.skip)
  const hits: SearchHit[] = []
  let offset = opts.offset ?? 0
  let done = false
  for (let request = 0; request < EXPLORE_REQUESTS && !done && hits.length < EXPLORE_MIN; request++) {
    let page
    try {
      page = await exploreWorks(genre, { ...opts, offset })
    } catch (e) {
      if (hits.length && !opts.signal?.aborted) break
      throw e
    }
    offset += page.count
    done = !page.count || offset >= page.total
    for (const doc of page.docs) {
      if (!themeKeeps(genre, doc.subject ?? [])) continue
      const hit = toHit(doc)
      if (have.has(hit.workId)) continue
      have.add(hit.workId)
      hits.push(hit)
    }
  }
  return { hits, offset, done }
}

export async function search(q: string, opts: FetchOptions & { offset?: number } = {}) {
  const { total, docs } = await searchWorks(q, { ...opts, limit: 20 })
  return { total, hits: docs.map(toHit) }
}

/**
 * Adelanta lo que más tarda al abrir un resultado (la obra y sus ediciones), que queda guardado. No
 * pregunta a Wikidata ni hace nada si el libro ya está en la biblioteca. Son las mismas peticiones que
 * hace la ficha previa (no «de fondo»): si se abre a medias, se suma a ellas y no se piden dos veces.
 */
export async function preloadWork(workId: string, signal: AbortSignal): Promise<void> {
  const mine = await db.books
    .where('workId')
    .equals(workId)
    .filter((b) => !b.deleted)
    .count()
  if (mine || signal.aborted) return
  const o = { persist: true, signal }
  // Si falla, ya lo intentará la ficha previa al abrirlo.
  await Promise.all([getWork(workId, o), getEditions(workId, o)]).catch(() => undefined)
}

/** Busca la obra completa y su edición principal (para añadir o para cambiar el emparejamiento). */
export async function resolveWork(workId: string, language: Book['language'] = 'es', opts: FetchOptions = {}): Promise<MatchResult | null> {
  const o = { persist: true, ...opts }
  // Las ediciones son lo que más tarda: se piden a la vez que la obra. Si la obra no existe (o falla), se
  // cancelan; y si se cancela desde fuera, caen las dos.
  const stop = new AbortController()
  const signal = opts.signal ? AbortSignal.any([opts.signal, stop.signal]) : stop.signal
  const request = getEditions(workId, { ...o, signal })
  // Que un fallo de las ediciones antes de tiempo no quede sin atender: se recoge más abajo.
  request.catch(() => undefined)
  let work
  try {
    work = await getWork(workId, o)
  } catch (e) {
    stop.abort()
    throw e
  }
  if (!work) {
    stop.abort()
    return null
  }
  const keys = (work.authors ?? [])
    .map((a) => a.author?.key)
    .filter((k): k is string => !!k)
    .slice(0, 3)
  const docs = await Promise.all(keys.map((k) => getAuthor(k, o).catch(() => null)))
  const entries = keys.map((key, i) => ({ key, doc: docs[i], name: docs[i]?.name ?? '' })).filter((e) => e.name)
  // En alfabeto latino: la ficha de Open Library trae a muchos en el suyo («Фёдор Достоевский»).
  const authors = await romanize(entries, o)
  const editions = await request
  const original = originalLanguage(editions)
  const { country } = await loadSettings()
  let main = await pickMainEdition(editions, language === 'original' ? (writtenLanguage(editions) ?? original ?? 'eng') : 'spa', checkCover, country)
  let fellBackToOriginal = false
  if (!main && language === 'es' && original) {
    main = await pickMainEdition(editions, original, checkCover, country)
    fellBackToOriginal = !!main
  }
  return { found: true, workId, work, authors, via: 'search', confidence: 'high', main, language: undefined, fellBackToOriginal, editions }
}

/**
 * Añade un libro elegido en la búsqueda. Aparece al momento; si la ficha
 * previa ya trajo la edición principal, se aplica en el acto, y si no, se
 * busca después (si falla, se queda con los datos del resultado).
 */
export async function addFromSearch(
  hit: SearchHit,
  status: Status,
  today: IsoDate,
  resolved?: MatchResult | null,
  opts: {
    /** La edición la eligió el usuario en la ficha previa: queda fijada, como al cambiarla en la ficha. */
    pinned?: boolean
    /**
     * La saga que ya enseñaba la lista de resultados (de Wikidata): se guarda al momento, así la
     * ficha la tiene aunque completar el libro tarde o falle (lo vio el usuario el 23-12-2026: la
     * lista decía la saga y la ficha no). Completarlo después la confirma o la mejora.
     */
    series?: { name: string; index?: string }
    /** La edición escaneada: es la que se guarda (fijada), aunque aún no haya llegado la obra entera. */
    edition?: Candidate
  } = {},
): Promise<Book> {
  const scanned = opts.edition
  const scannedLanguage = scanned?.language && scanned.language !== 'spa' ? ('original' as const) : undefined
  // Comprobar y dar de alta en la misma transacción: un doble toque no crea dos libros.
  const { book, existed } = await db.transaction('rw', db.books, db.readings, async () => {
    const existing = (await db.books.where('workId').equals(hit.workId).toArray()).find((b) => !b.deleted)
    if (existing) return { book: existing, existed: true }
    const added = await addBook(
      {
        title: hit.title,
        authors: hit.authors,
        coverId: hit.coverId,
        // El del resultado es de otra edición: con una elegida, vale solo el suyo.
        isbn: opts.pinned && resolved?.main ? undefined : hit.isbn,
        originalYear: hit.year,
        workId: hit.workId,
        source: 'search',
        ...(opts.series ? { series: opts.series.name, seriesIndex: opts.series.index, seriesSource: 'wikidata' as const } : {}),
        ...(scanned
          ? { ...editionFields(scanned, hit.workId), editionPinned: true, ...(scannedLanguage ? { language: scannedLanguage } : {}) }
          : {}),
      },
      status,
      today,
    )
    return { book: added, existed: false }
  })
  if (existed) return book
  const complete = (id: string) => void enrichBook(id).catch(() => undefined)
  if (scanned) {
    await db.editions.put(toEdition(scanned.edition, hit.workId))
    const apply = async (m: MatchResult) =>
      applyMatch(book.id, { ...m, main: scanned, fellBackToOriginal: scannedLanguage === 'original' }, { reviewed: true, automatic: true })
    if (resolved) complete(await apply(resolved))
    else
      void resolveWork(hit.workId)
        .then(async (m) => m && complete(await apply(m)))
        .catch(() => undefined)
    return (await db.books.get(book.id)) ?? book
  }
  if (resolved) {
    // La edición principal la elige la app: automática, tarde lo que tarde. La que elige el usuario se fija después.
    const id = await applyMatch(book.id, resolved, { reviewed: true, automatic: true })
    if (opts.pinned) await updateBook(id, { editionPinned: true })
    complete(id)
    return (await db.books.get(id)) ?? book
  }
  void resolveWork(hit.workId)
    .then(async (m) => m && complete(await applyMatch(book.id, m, { reviewed: true, automatic: true })))
    .catch(() => undefined)
  return book
}
