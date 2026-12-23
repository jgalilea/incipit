/**
 * Repositorio: todas las escrituras pasan por aquí, para que cada registro
 * lleve su `updatedAt` y nada se borre de verdad (se marca `deleted`).
 *
 * Deshacer: antes de cada cambio se toma una instantánea del libro y sus
 * lecturas; restaurarla vuelve todo a como estaba (también con un
 * `updatedAt` nuevo, para que la sincronización lo trate como un cambio más).
 */
import { db } from './db'
import type { Book, IsoDate, Reading, Status } from '../lib/model'
import { changeStatus, deleteReading, editReading, openReading, type EditError, type ReadingsChange } from '../lib/readings'
import { withProgress } from '../lib/progress'
import { clampRating } from '../lib/rating'

/**
 * Identificador UUID v4. `crypto.randomUUID` solo existe en páginas seguras
 * (HTTPS o localhost): abierta desde la IP de la red, se genera a mano con
 * `getRandomValues`, que sí está siempre.
 */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 0x0f) | 0x40
  b[8] = (b[8]! & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

let lastStamp = 0
/** Marca de tiempo estrictamente creciente (dos escrituras seguidas nunca empatan). */
export function stamp(): number {
  const now = Date.now()
  lastStamp = now > lastStamp ? now : lastStamp + 1
  return lastStamp
}

export interface Snapshot {
  book: Book
  readings: Reading[]
}

/** Resultado de un cambio que se puede deshacer. */
export interface Change {
  message: string
  undo: Snapshot
}

export type NewBook = Omit<
  Book,
  'id' | 'updatedAt' | 'deleted' | 'status' | 'rating' | 'notes' | 'progressUnit' | 'editionPinned' | 'language' | 'addedAt'
> &
  Partial<Pick<Book, 'rating' | 'notes' | 'progressUnit' | 'editionPinned' | 'language' | 'addedAt' | 'id'>>

export async function getBook(id: string): Promise<Book | undefined> {
  const b = await db.books.get(id)
  return b && !b.deleted ? b : undefined
}

export async function liveReadings(bookId: string): Promise<Reading[]> {
  return (await db.readings.where('bookId').equals(bookId).toArray()).filter((r) => !r.deleted)
}

export async function snapshot(bookId: string): Promise<Snapshot> {
  const book = await db.books.get(bookId)
  if (!book) throw new Error(`No existe el libro ${bookId}`)
  return { book: structuredClone(book), readings: structuredClone(await liveReadings(bookId)) }
}

/** Escribe la lista nueva de lecturas de un libro: guarda las nuevas o cambiadas y marca las que faltan. */
async function writeReadings(bookId: string, next: Reading[]): Promise<void> {
  const current = await liveReadings(bookId)
  const byId = new Map(current.map((r) => [r.id, r]))
  const keep = new Set(next.map((r) => r.id))
  const puts: Reading[] = []
  const content = (r: Reading) => JSON.stringify([r.start, r.end, r.result, r.progress])
  for (const r of next) {
    const old = byId.get(r.id)
    if (!old || content(old) !== content(r)) puts.push({ ...r, bookId, deleted: 0, updatedAt: stamp() })
  }
  for (const r of current) if (!keep.has(r.id)) puts.push({ ...r, deleted: 1, updatedAt: stamp() })
  if (puts.length) await db.readings.bulkPut(puts)
}

export async function restore(snap: Snapshot): Promise<void> {
  await db.transaction('rw', db.books, db.readings, async () => {
    await db.books.put({ ...snap.book, updatedAt: stamp() })
    await writeReadings(snap.book.id, snap.readings)
  })
}

async function applyChange(book: Book, change: ReadingsChange, extra: Partial<Book> = {}): Promise<void> {
  await db.transaction('rw', db.books, db.readings, async () => {
    await writeReadings(book.id, change.readings)
    // Se relee: lo que escribieron mientras tanto las tareas en segundo plano no se pierde.
    const current = (await db.books.get(book.id)) ?? book
    await db.books.put({ ...current, ...extra, status: change.status, updatedAt: stamp() })
  })
}

/** Da de alta un libro en el estado elegido (con su lectura si es Leyendo, Leído o Abandonado). */
export async function addBook(input: NewBook, status: Status, today: IsoDate): Promise<Book> {
  const book: Book = {
    rating: 0,
    notes: '',
    progressUnit: null,
    editionPinned: false,
    language: 'es',
    addedAt: today,
    ...input,
    id: input.id ?? newId(),
    status: 'toRead',
    updatedAt: stamp(),
    deleted: 0,
  }
  book.rating = clampRating(book.rating)
  await db.transaction('rw', db.books, db.readings, async () => {
    await db.books.put(book)
    const change = changeStatus(book.id, 'toRead', [], status, today, newId)
    if (change) await applyChange(book, change)
  })
  return (await db.books.get(book.id))!
}

export async function setStatus(bookId: string, status: Status, today: IsoDate): Promise<Change | null> {
  const undo = await snapshot(bookId)
  const change = changeStatus(bookId, undo.book.status, undo.readings, status, today, newId)
  if (!change) return null
  await applyChange(undo.book, change)
  return { message: change.message, undo }
}

export async function editReadingDates(
  bookId: string,
  readingId: string,
  patch: { start?: IsoDate | null; end?: IsoDate | null },
  today: IsoDate,
): Promise<Change | { error: EditError }> {
  const undo = await snapshot(bookId)
  const change = editReading(undo.book.status, undo.readings, readingId, patch, today)
  if ('error' in change) return change
  await applyChange(undo.book, change)
  return { message: change.message, undo }
}

export async function removeReading(bookId: string, readingId: string): Promise<Change> {
  const undo = await snapshot(bookId)
  const change = deleteReading(undo.book.status, undo.readings, readingId)
  await applyChange(undo.book, change)
  return { message: change.message, undo }
}

/** Anota por dónde vas en la lectura en curso. */
export async function setProgress(bookId: string, fraction: number, today: IsoDate): Promise<void> {
  await db.transaction('rw', db.readings, async () => {
    const open = openReading(await liveReadings(bookId))
    if (!open) return
    await db.readings.put({ ...withProgress(open, fraction, today), updatedAt: stamp() })
  })
}

/** «Lo terminé»: progreso al 100 % y el libro pasa a Leídos. */
export async function finishBook(bookId: string, today: IsoDate): Promise<Change | null> {
  const undo = await snapshot(bookId)
  await setProgress(bookId, 1, today)
  const book = (await db.books.get(bookId))!
  const change = changeStatus(bookId, book.status, await liveReadings(bookId), 'read', today, newId)
  if (!change) return null
  await applyChange(book, change)
  return { message: change.message, undo }
}

export async function updateBook(bookId: string, patch: Partial<Omit<Book, 'id' | 'updatedAt' | 'deleted'>>): Promise<Snapshot> {
  // Lectura y escritura en la misma transacción: solo cambia lo del parche, aunque el enriquecimiento
  // o la cola estén escribiendo a la vez.
  return db.transaction('rw', db.books, db.readings, async () => {
    const undo = await snapshot(bookId)
    const next = { ...undo.book, ...patch, updatedAt: stamp() }
    if (patch.rating !== undefined) next.rating = clampRating(patch.rating)
    await db.books.put(next)
    return undo
  })
}

/** Borra un libro (y sus lecturas). Se puede deshacer con la instantánea. */
export async function deleteBook(bookId: string): Promise<Change> {
  const undo = await snapshot(bookId)
  await db.transaction('rw', db.books, db.readings, async () => {
    await writeReadings(bookId, [])
    await db.books.put({ ...undo.book, deleted: 1, updatedAt: stamp() })
  })
  return { message: `«${undo.book.title}» eliminado`, undo }
}
