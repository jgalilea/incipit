/**
 * Repositorio: todas las escrituras pasan por aquí, para que cada registro
 * lleve su `updatedAt` y nada se borre de verdad (se marca `deleted`).
 *
 * Deshacer: antes de cada cambio se toma una instantánea del libro y sus
 * lecturas, y otra justo después. Restaurar vuelve atrás solo lo que cambió esa
 * acción y nadie ha tocado después (con un `updatedAt` nuevo, para que la
 * sincronización lo trate como un cambio más): lo que llegó de otro dispositivo
 * mientras tanto se respeta (revisión independiente, 23-12-2026).
 */
import { db } from './db'
import type { Book, IsoDate, Reading, Status } from '../lib/model'
import { changeStatus, deleteReading, editReading, openReading, type EditError, type ReadingsChange } from '../lib/readings'
import { withProgress } from '../lib/progress'
import { clampRating } from '../lib/rating'
import { stamp } from './stamp'
import { stableJson } from '../sync/merge'
import { byUser } from '../sync/clocks'
import { confirmedBy, pairOf, SERIES_GROUP } from '../lib/groups'
import { MANUAL_FIELDS } from '../lib/manual'

export { stamp }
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


export interface Snapshot {
  book: Book
  readings: Reading[]
  /** Cómo quedó todo justo después del cambio. Sin él, deshacer lo devuelve todo a la instantánea. */
  after?: { book: Book; readings: Reading[] }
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

/** Toma la instantánea de después del cambio (para deshacer solo lo suyo). */
async function withAfter(undo: Snapshot): Promise<Snapshot> {
  const now = await snapshot(undo.book.id)
  return { ...undo, after: { book: now.book, readings: now.readings } }
}

/** Campos que no se comparan al deshacer (metadatos). */
const META = new Set(['id', 'updatedAt', 'clocks', 'dirty'])
const same = (a: unknown, b: unknown) => a === b || stableJson(a) === stableJson(b)
const UNDO_GROUPS = [SERIES_GROUP, ...MANUAL_FIELDS.map(pairOf)]
const readingContent = (r: Reading | undefined) => (r ? stableJson([r.bookId, r.start, r.end, r.result, r.progress]) : '')

export async function restore(snap: Snapshot): Promise<void> {
  await db.transaction('rw', db.books, db.readings, async () => {
    const after = snap.after
    if (!after) {
      await db.books.put({ ...snap.book, updatedAt: stamp() })
      await writeReadings(snap.book.id, snap.readings)
      return
    }
    // El libro: cada campo que cambió la acción y sigue como lo dejó, vuelve a como estaba.
    const current = await db.books.get(snap.book.id)
    if (current) {
      const before = snap.book as unknown as Record<string, unknown>
      const done = after.book as unknown as Record<string, unknown>
      const next = { ...current } as unknown as Record<string, unknown>
      let touched = false
      const revert = (k: string) => {
        if (before[k] === undefined) delete next[k]
        else next[k] = structuredClone(before[k])
        touched = true
      }
      // Lo que va junto (la saga; un dato y su marca) vuelve entero o no vuelve: si alguien ha escrito
      // alguno después, se deja como está.
      const clock = (b: Book, k: string) => (b as { clocks?: Record<string, number> }).clocks?.[k]
      const confirmed: string[] = []
      for (const group of UNDO_GROUPS) {
        if (group.every((k) => same(before[k], done[k]) && clock(snap.book, k) === clock(after.book, k))) continue
        if (!group.every((k) => same(next[k], done[k]) && clock(current, k) === clock(after.book, k))) continue
        group.forEach(revert)
        confirmed.push(...group)
      }
      const grouped = new Set(UNDO_GROUPS.flat())
      for (const k of new Set([...Object.keys(before), ...Object.keys(done)])) {
        if (META.has(k) || grouped.has(k) || same(before[k], done[k]) || !same(next[k], done[k])) continue
        revert(k)
      }
      if (touched) await db.books.put(byUser({ ...(next as unknown as Book), updatedAt: stamp() }, confirmed))
    }
    // Las lecturas: igual, cada una entera.
    const puts: Reading[] = []
    for (const id of new Set([...snap.readings, ...after.readings].map((r) => r.id))) {
      const was = snap.readings.find((r) => r.id === id)
      const done = after.readings.find((r) => r.id === id)
      const stored = await db.readings.get(id)
      const now = stored && !stored.deleted ? stored : undefined
      if (readingContent(was) === readingContent(done) || readingContent(now) !== readingContent(done)) continue
      if (was) puts.push({ ...(stored ?? was), ...was, deleted: 0, updatedAt: stamp() })
      else if (stored) puts.push({ ...stored, deleted: 1, updatedAt: stamp() })
    }
    if (puts.length) await db.readings.bulkPut(puts)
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
    await db.books.put(byUser(book, confirmedBy(input)))
    const change = changeStatus(book.id, 'toRead', [], status, today, newId)
    if (change) await applyChange(book, change)
  })
  return (await db.books.get(book.id))!
}

/**
 * Un cambio que se puede deshacer, entero en una transacción: la instantánea de antes, el cambio y la
 * de después. Así ninguna otra escritura (completar el libro, la sincronización) cae entre medias y
 * «Deshacer» no se la lleva (segunda revisión independiente, 24-12-2026).
 */
function undoable<T>(work: () => Promise<T>): Promise<T> {
  return db.transaction('rw', db.books, db.readings, work)
}

export async function setStatus(bookId: string, status: Status, today: IsoDate): Promise<Change | null> {
  return undoable(async () => {
    const undo = await snapshot(bookId)
    const change = changeStatus(bookId, undo.book.status, undo.readings, status, today, newId)
    if (!change) return null
    await applyChange(undo.book, change)
    return { message: change.message, undo: await withAfter(undo) }
  })
}

export async function editReadingDates(
  bookId: string,
  readingId: string,
  patch: { start?: IsoDate | null; end?: IsoDate | null },
  today: IsoDate,
): Promise<Change | { error: EditError }> {
  return undoable(async () => {
    const undo = await snapshot(bookId)
    const change = editReading(undo.book.status, undo.readings, readingId, patch, today)
    if ('error' in change) return change
    await applyChange(undo.book, change)
    return { message: change.message, undo: await withAfter(undo) }
  })
}

export async function removeReading(bookId: string, readingId: string): Promise<Change> {
  return undoable(async () => {
    const undo = await snapshot(bookId)
    const change = deleteReading(undo.book.status, undo.readings, readingId)
    await applyChange(undo.book, change)
    return { message: change.message, undo: await withAfter(undo) }
  })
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
  return undoable(async () => {
    const undo = await snapshot(bookId)
    await setProgress(bookId, 1, today)
    const book = (await db.books.get(bookId))!
    const change = changeStatus(bookId, book.status, await liveReadings(bookId), 'read', today, newId)
    if (!change) return null
    await applyChange(book, change)
    return { message: change.message, undo: await withAfter(undo) }
  })
}

export async function updateBook(bookId: string, patch: Partial<Omit<Book, 'id' | 'updatedAt' | 'deleted'>>): Promise<Snapshot> {
  // Lectura y escritura en la misma transacción: solo cambia lo del parche, aunque el enriquecimiento
  // o la cola estén escribiendo a la vez.
  return db.transaction('rw', db.books, db.readings, async () => {
    const undo = await snapshot(bookId)
    const next = { ...undo.book, ...patch, updatedAt: stamp() }
    if (patch.rating !== undefined) next.rating = clampRating(patch.rating)
    await db.books.put(byUser(next, confirmedBy(patch)))
    return withAfter(undo)
  })
}

/** Borra un libro (y sus lecturas). Se puede deshacer con la instantánea. */
export async function deleteBook(bookId: string): Promise<Change> {
  return undoable(async () => {
    const undo = await snapshot(bookId)
    await writeReadings(bookId, [])
    await db.books.put({ ...undo.book, deleted: 1, updatedAt: stamp() })
    return { message: `«${undo.book.title}» eliminado`, undo: await withAfter(undo) }
  })
}
