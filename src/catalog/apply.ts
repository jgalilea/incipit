/**
 * Guardar en un libro lo que se encontró en el catálogo: la obra, la edición
 * principal y la copia de sus datos para mostrar sin red. Si ya había otro
 * libro de la misma obra, se funden (src/db/duplicates.ts).
 */
import { db } from '../db/db'
import { stamp, updateBook } from '../db/repo'
import { mergeDuplicates } from '../db/duplicates'
import { manualOf, noMarks, withoutManual } from '../lib/manual'
import { EDITION_FIELDS, WORK_GROUP } from '../lib/groups'
import { automatic, byUser } from '../sync/clocks'
import type { Book, MatchConfidence, Work } from '../lib/model'
import { toEdition, type Candidate } from './edition'
import type { MatchResult } from './match'
import { descriptionOf, idOf, type OLWork } from './openLibrary'
import { cleanTitle, splitTitle, yearIn } from './text'
import { catalogAuthors } from './authors'

export function toWork(w: OLWork, authors: string[]): Work {
  return {
    id: idOf(w.key),
    title: cleanTitle(w.title),
    authors,
    authorKeys: (w.authors ?? []).map((a) => a.author?.key).filter((k): k is string => !!k),
    firstPublishYear: yearIn(w.first_publish_date),
    description: descriptionOf(w.description),
    subjects: w.subjects?.slice(0, 20),
    fetchedAt: Date.now(),
  }
}

/** Los datos que son de una edición concreta: al cambiarla, los de la anterior no valen. */
const OF_EDITION = ['pages', 'isbn', 'publisher', 'year'] as const

/** Lo que hay que escribir al pasar un libro a otra edición: lo que la nueva no tiene, se quita. */
export function switchEdition(book: Book, fields: Partial<Book>): Partial<Book> {
  if (!book.editionId || fields.editionId === book.editionId) return fields
  return { ...Object.fromEntries(OF_EDITION.map((k) => [k, undefined])), ...fields }
}

/**
 * El usuario elige una edición en la ficha: queda fijada y es pedir sus datos, también sobre lo
 * escrito a mano. Lo que la nueva no tiene (páginas, ISBN, editorial, año) se vacía.
 */
export async function chooseEdition(book: Book, c: Candidate): Promise<void> {
  await db.editions.put(toEdition(c.edition, book.workId!))
  const current = (await db.books.get(book.id)) ?? book
  const fields = switchEdition(current, editionFields(c, book.workId!))
  await updateBook(book.id, { ...fields, editionPinned: true, ...noMarks(EDITION_FIELDS) })
}

/** Los datos del libro que salen de la edición elegida (sin los que la edición no tiene). */
export function editionFields(main: Candidate, workId: string): Partial<Book> {
  const e = toEdition(main.edition, workId)
  const { title } = splitTitle(e.title)
  return dropUndefined({
    editionId: e.id,
    title: title || e.title,
    pages: e.pages,
    coverId: e.coverId,
    isbn: e.isbn13 ?? e.isbn10,
    publisher: e.publisher,
    year: e.year,
  })
}

function dropUndefined<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k]
  return o
}

export async function applyMatch(
  bookId: string,
  m: MatchResult,
  opts: {
    reviewed?: boolean
    confidence?: MatchConfidence
    /** El usuario lo ha elegido (otra obra en Revisar, «Volver a la automática»): sustituye lo escrito a mano. */
    replaceManual?: boolean
    /** La edición la elige la app, no el usuario (la cola, o al añadir desde Buscar): con reloj débil (src/sync/clocks.ts). */
    automatic?: boolean
  } = {},
): Promise<string> {
  const work = toWork(m.work, m.authors)
  // Se conservan los datos de Wikidata que ya hubiera (los renueva luego el enriquecimiento).
  const old = await db.works.get(work.id)
  await db.works.put({ ...work, wikidataId: old?.wikidataId, titleEs: old?.titleEs, wikipediaEs: old?.wikipediaEs, translation: old?.translation })
  if (m.main) await db.editions.put(toEdition(m.main.edition, m.workId))

  return db.transaction('rw', db.books, db.readings, async () => {
    const book = await db.books.get(bookId)
    if (!book || book.deleted) return bookId
    const pinned = book.editionPinned && book.workId === m.workId
    // Otra obra: la saga que pusieron las fuentes era de la anterior; la renueva el enriquecimiento. La de
    // Goodreads (del título del usuario) y la escrita a mano se quedan.
    const otherWork = !!book.workId && book.workId !== m.workId
    const staleSeries = otherWork && (book.seriesSource === 'wikidata' || book.seriesSource === 'openlibrary')
    // Lo que el catálogo no tiene se conserva (las páginas de Goodreads, por ejemplo).
    // Al pasar a otra edición, lo que la nueva no tiene se quita (no se quedan las páginas de la anterior).
    const fields: Partial<Book> = pinned ? {} : m.main ? switchEdition(book, editionFields(m.main, m.workId)) : { title: work.title || book.title }
    const typed = opts.replaceManual ? noMarks() : book
    const next: Book = {
      ...book,
      ...withoutManual(typed, fields),
      ...(opts.replaceManual ? noMarks() : {}),
      ...(staleSeries ? { series: undefined, seriesIndex: undefined, seriesSource: undefined } : {}),
      // Tampoco se quedan los géneros automáticos de la obra anterior (los puestos a mano, sí).
      ...(otherWork && book.genres?.source === 'auto' ? { genres: undefined } : {}),
      workId: m.workId,
      authors: manualOf(typed).includes('authors') ? book.authors : catalogAuthors(book.authors, m.authors),
      originalYear: book.originalYear ?? work.firstPublishYear,
      language: m.fellBackToOriginal ? 'original' : book.language,
      // Edición nueva: hay que volver a completarla con Wikidata y la BNE.
      enrichedAt: undefined,
      match: {
        ...book.match,
        state: 'matched',
        confidence: opts.confidence ?? m.confidence,
        via: m.via,
        reviewed: opts.reviewed ?? book.match?.reviewed,
      },
      updatedAt: stamp(),
    }
    // Elegida por el usuario: lo que queda cuenta como decidido ahora, también lo que no cambie.
    await db.books.put(opts.automatic ? automatic(next) : byUser(next, opts.replaceManual ? WORK_GROUP : []))
    return mergeDuplicates(next)
  })
}

export { mergeDuplicates }
