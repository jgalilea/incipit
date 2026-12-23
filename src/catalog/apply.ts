/**
 * Guardar en un libro lo que se encontró en el catálogo: la obra, la edición
 * principal y la copia de sus datos para mostrar sin red. También funde los
 * libros duplicados de una misma obra en uno con varias lecturas.
 */
import { db } from '../db/db'
import { stamp } from '../db/repo'
import type { Book, MatchConfidence, Work } from '../lib/model'
import { deduceStatus, sortReadings } from '../lib/readings'
import { toEdition, type Candidate } from './edition'
import type { MatchResult } from './match'
import { descriptionOf, idOf, type OLWork } from './openLibrary'
import { cleanTitle, splitTitle, yearIn } from './text'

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
  opts: { reviewed?: boolean; confidence?: MatchConfidence } = {},
): Promise<string> {
  const work = toWork(m.work, m.authors)
  // Se conservan los datos de Wikidata que ya hubiera (los renueva luego el enriquecimiento).
  const old = await db.works.get(work.id)
  await db.works.put({ ...work, wikidataId: old?.wikidataId, titleEs: old?.titleEs, wikipediaEs: old?.wikipediaEs })
  if (m.main) await db.editions.put(toEdition(m.main.edition, m.workId))

  return db.transaction('rw', db.books, db.readings, async () => {
    const book = await db.books.get(bookId)
    if (!book || book.deleted) return bookId
    const pinned = book.editionPinned && book.workId === m.workId
    // Lo que el catálogo no tiene se conserva (las páginas de Goodreads, por ejemplo).
    const fields: Partial<Book> = pinned ? {} : m.main ? editionFields(m.main, m.workId) : { title: work.title || book.title }
    const next: Book = {
      ...book,
      ...fields,
      workId: m.workId,
      authors: m.authors.length ? m.authors : book.authors,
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
    await db.books.put(next)
    return mergeDuplicates(next)
  })
}

/**
 * Si ya hay otro libro de la misma obra, se funden en uno (el más antiguo en
 * la biblioteca) con todas las lecturas. Devuelve el id del que queda.
 *
 * La sincronización (src/sync/normalize.ts) pasa sus propios gemelos (también
 * los que comparten id de Goodreads) y pide un orden estable: los dos
 * dispositivos tienen que elegir el mismo libro aunque sus `updatedAt` aún no
 * coincidan, así que el empate se deshace por id.
 */
export async function mergeDuplicates(book: Book, opts: { twins?: Book[]; stableOrder?: boolean } = {}): Promise<string> {
  if (!book.workId && !opts.twins) return book.id
  const twins = opts.twins ?? (await db.books.where('workId').equals(book.workId!).toArray()).filter((b) => !b.deleted && b.id !== book.id)
  if (!twins.length) return book.id
  const all = [book, ...twins].sort(
    (a, b) => a.addedAt.localeCompare(b.addedAt) || (opts.stableOrder ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.updatedAt - b.updatedAt),
  )
  const target = all[0]!
  const others = all.slice(1)

  const moved = (
    await db.readings
      .where('bookId')
      .anyOf(others.map((b) => b.id))
      .toArray()
  ).filter((r) => !r.deleted)
  // Solo puede quedar una lectura abierta: las demás pasan a abandonadas.
  const own = (await db.readings.where('bookId').equals(target.id).toArray()).filter((r) => !r.deleted)
  let open = own.some((r) => r.result === 'ongoing')
  for (const r of sortReadings(moved).reverse()) {
    r.bookId = target.id
    if (r.result === 'ongoing') {
      if (open) r.result = 'abandoned'
      open = true
    }
    r.updatedAt = stamp()
  }
  await db.readings.bulkPut(moved)

  const readings = [...own, ...moved]
  const statuses = all.map((b) => b.status)
  const current = statuses.includes('reading')
    ? 'reading'
    : statuses.includes('read')
      ? 'read'
      : statuses.includes('abandoned')
        ? 'abandoned'
        : 'toRead'
  // Los textos iguales (el mismo libro importado en dos dispositivos) no se repiten.
  const joined = (texts: (string | undefined)[]) => [...new Set(texts.filter(Boolean))].join('\n\n')
  const notes = joined(all.map((b) => b.notes))
  const review = joined(all.map((b) => b.imported?.review))
  const privateNotes = joined(all.map((b) => b.imported?.privateNotes))
  await db.books.put({
    ...target,
    status: deduceStatus(current, readings),
    rating: Math.max(...all.map((b) => b.rating)),
    notes,
    imported: review || privateNotes ? { review: review || undefined, privateNotes: privateNotes || undefined } : undefined,
    goodreadsIds: [...new Set(all.flatMap((b) => b.goodreadsIds ?? []))],
    pages: target.pages ?? others.find((b) => b.pages)?.pages,
    updatedAt: stamp(),
  })
  await db.books.bulkPut(others.map((b) => ({ ...b, deleted: 1 as const, updatedAt: stamp() })))
  return target.id
}
