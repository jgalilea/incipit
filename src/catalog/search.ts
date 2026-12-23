/**
 * Búsqueda para la interfaz y alta de un libro desde el catálogo.
 */
import { addBook, updateBook } from '../db/repo'
import { db } from '../db/db'
import type { Book, IsoDate, Status } from '../lib/model'
import { applyMatch } from './apply'
import { enrichBook } from './enrich'
import { checkCover } from './covers'
import { originalLanguage, pickMainEdition, writtenLanguage } from './edition'
import type { MatchResult } from './match'
import { getAuthor, getEditions, getWork, idOf, searchWorks, searchWorksByIds, type FetchOptions, type OLSearchDoc } from './openLibrary'
import { cleanTitle, splitTitle } from './text'

export interface SearchHit {
  workId: string
  title: string
  authors: string[]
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

export async function search(q: string, opts: FetchOptions & { offset?: number } = {}) {
  const { total, docs } = await searchWorks(q, { ...opts, limit: 20 })
  return { total, hits: docs.map(toHit) }
}

/** Busca la obra completa y su edición principal (para añadir o para cambiar el emparejamiento). */
export async function resolveWork(workId: string, language: Book['language'] = 'es', opts: FetchOptions = {}): Promise<MatchResult | null> {
  const o = { persist: true, ...opts }
  const work = await getWork(workId, o)
  if (!work) return null
  const keys = (work.authors ?? [])
    .map((a) => a.author?.key)
    .filter((k): k is string => !!k)
    .slice(0, 3)
  const authors = (await Promise.all(keys.map((k) => getAuthor(k, o).catch(() => null))))
    .map((a) => a?.name)
    .filter((n): n is string => !!n)
  const editions = await getEditions(workId, o)
  const original = originalLanguage(editions)
  let main = await pickMainEdition(editions, language === 'original' ? (writtenLanguage(editions) ?? original ?? 'eng') : 'spa', checkCover)
  let fellBackToOriginal = false
  if (!main && language === 'es' && original) {
    main = await pickMainEdition(editions, original, checkCover)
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
  } = {},
): Promise<Book> {
  // Comprobar y dar de alta en la misma transacción: un doble toque no crea dos libros.
  const { book, existed } = await db.transaction('rw', db.books, db.readings, async () => {
    const existing = (await db.books.where('workId').equals(hit.workId).toArray()).find((b) => !b.deleted)
    if (existing) return { book: existing, existed: true }
    const added = await addBook(
      {
        title: hit.title,
        authors: hit.authors,
        coverId: hit.coverId,
        isbn: hit.isbn,
        originalYear: hit.year,
        workId: hit.workId,
        source: 'search',
        ...(opts.series ? { series: opts.series.name, seriesIndex: opts.series.index, seriesSource: 'wikidata' as const } : {}),
      },
      status,
      today,
    )
    return { book: added, existed: false }
  })
  if (existed) return book
  const complete = (id: string) => void enrichBook(id).catch(() => undefined)
  if (resolved) {
    const id = await applyMatch(book.id, resolved, { reviewed: true })
    if (opts.pinned) await updateBook(id, { editionPinned: true })
    complete(id)
    return (await db.books.get(id)) ?? book
  }
  void resolveWork(hit.workId)
    .then(async (m) => m && complete(await applyMatch(book.id, m, { reviewed: true })))
    .catch(() => undefined)
  return book
}
