/**
 * Importación de Goodreads, en dos tiempos:
 *  1. La biblioteca aparece al momento con los datos del CSV (todo en una
 *     transacción). Cada libro queda con el emparejamiento «pendiente».
 *  2. La cola (queue.ts) busca cada libro en Open Library en segundo plano.
 *
 * Reimportar no duplica nada: las filas cuyo id de Goodreads ya está en la
 * biblioteca se saltan.
 */
import { db } from '../db/db'
import { newId, stamp } from '../db/repo'
import type { Book, IsoDate, Reading } from '../lib/model'
import { isComic, type GoodreadsRow } from './goodreads'

export interface ImportPlan {
  /** Filas nuevas que no son cómics: se importan. */
  books: GoodreadsRow[]
  /** Cómics y manga detectados: no se importan salvo que se marquen. */
  comics: GoodreadsRow[]
  /** Ya estaban en la biblioteca (por su id de Goodreads). */
  existing: number
}

export async function planImport(rows: GoodreadsRow[]): Promise<ImportPlan> {
  const known = new Set<string>()
  await db.books.each((b) => {
    if (!b.deleted) for (const id of b.goodreadsIds ?? []) known.add(id)
  })
  const fresh = rows.filter((r) => !known.has(r.goodreadsId))
  return {
    books: fresh.filter((r) => !isComic(r.comicHints)),
    comics: fresh.filter((r) => isComic(r.comicHints)),
    existing: rows.length - fresh.length,
  }
}

/** Lecturas de una fila: el número de relecturas se convierte en lecturas. */
export function readingsFor(row: GoodreadsRow, bookId: string): Reading[] {
  const make = (end: IsoDate | null, result: Reading['result']): Reading => ({
    id: newId(),
    bookId,
    start: null,
    end,
    result,
    progress: [],
    updatedAt: stamp(),
    deleted: 0,
  })
  const previous = (n: number) => Array.from({ length: Math.max(0, n) }, () => make(null, 'finished'))
  switch (row.status) {
    case 'read':
      // La última lectura lleva la fecha de Goodreads; las anteriores, ninguna.
      return [...previous(row.readCount - 1), make(row.dateRead ?? null, 'finished')]
    case 'abandoned':
      return [...previous(row.readCount - 1), make(row.dateRead ?? null, 'abandoned')]
    case 'reading':
      return [...previous(row.readCount - 1), make(null, 'ongoing')]
    case 'toRead':
      return previous(row.readCount)
  }
}

export function bookFor(row: GoodreadsRow, today: IsoDate): Book {
  const imported: Book['imported'] = {}
  if (row.review) imported.review = row.review
  if (row.privateNotes) imported.privateNotes = row.privateNotes
  return {
    id: newId(),
    updatedAt: stamp(),
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title: row.title,
    authors: row.authors,
    series: row.series,
    seriesIndex: row.seriesIndex,
    pages: row.pages,
    isbn: row.isbn,
    publisher: row.publisher,
    year: row.year,
    originalYear: row.originalYear,
    status: row.status,
    rating: row.rating,
    notes: '',
    imported: Object.keys(imported).length ? imported : undefined,
    progressUnit: null,
    addedAt: row.dateAdded ?? today,
    source: 'goodreads',
    goodreadsIds: [row.goodreadsId],
    goodreadsFormat: row.binding,
    match: { state: 'pending', attempts: 0, sourceTitle: row.rawTitle, sourceAuthor: row.authors[0] },
    isComic: isComic(row.comicHints) || undefined,
  }
}

/** Da de alta las filas elegidas. Devuelve cuántos libros se crearon. */
export async function importRows(rows: GoodreadsRow[], today: IsoDate): Promise<number> {
  const books: Book[] = []
  const readings: Reading[] = []
  for (const row of rows) {
    const book = bookFor(row, today)
    books.push(book)
    readings.push(...readingsFor(row, book.id))
  }
  await db.transaction('rw', db.books, db.readings, async () => {
    await db.books.bulkPut(books)
    await db.readings.bulkPut(readings)
  })
  return books.length
}
