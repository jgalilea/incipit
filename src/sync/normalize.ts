/**
 * Después de recibir cambios, los libros afectados se revisan con las reglas
 * de siempre (docs/v2/sincronizacion.md §3):
 *
 * - Libros de la misma obra, o con el mismo id de Goodreads (el mismo CSV
 *   importado en dos dispositivos), se funden en uno con todas sus lecturas.
 * - Solo una lectura abierta por libro: si dos dispositivos abrieron una cada
 *   uno, se juntan en la que empezó antes, con el progreso de las dos.
 * - El estado se deduce de las lecturas si no cuadra con ellas.
 * - Un emparejado «con error» que ya tiene obra y edición (el intento fallido de un dispositivo junto
 *   a lo que encontró otro) queda como emparejado. Si lo había pedido el usuario (cambiar de idioma en
 *   Revisar), el error se queda a la vista.
 *
 * Las reglas son deterministas (orden estable por fecha de alta e id), así que
 * dos dispositivos con los mismos datos llegan al mismo resultado. Lo que se
 * escribe aquí son cambios locales: vuelven al servidor en la siguiente vuelta.
 */
import { db } from '../db/db'
import { byAge, mergeDuplicates } from '../db/duplicates'
import { stamp } from '../db/stamp'
import { automatic, isUndecided } from './clocks'
import type { SyncRecord } from './merge'
import type { Book, ProgressMark, Reading } from '../lib/model'
import { deduceStatus } from '../lib/readings'

const live = <T extends { deleted: 0 | 1 }>(xs: T[]) => xs.filter((x) => !x.deleted)

/**
 * Lecturas vivas de un libro borrado que tiene un gemelo vivo: pasan al gemelo
 * (el que quedaría al fundir). Pasa si dos dispositivos funden gemelos distintos
 * a la vez: uno mueve lecturas a un libro que el otro acaba de borrar. Sin
 * gemelo vivo no se toca nada: borrar gana a un cambio a la vez (decidido).
 */
async function adoptOrphans(book: Book): Promise<string | null> {
  const orphans = live(await db.readings.where('bookId').equals(book.id).toArray())
  if (!orphans.length) return null
  const heir = (await twinsOf(book)).sort(byAge)[0]
  if (!heir) return null
  // Si así quedan dos lecturas abiertas, se juntan justo después (joinOpenReadings).
  await db.readings.bulkPut(orphans.map((r) => ({ ...r, bookId: heir.id, updatedAt: stamp() })))
  return heir.id
}

async function twinsOf(book: Book): Promise<Book[]> {
  const found = new Map<string, Book>()
  if (book.workId) for (const b of await db.books.where('workId').equals(book.workId).toArray()) found.set(b.id, b)
  for (const g of book.goodreadsIds ?? []) for (const b of await db.books.where('goodreadsIds').equals(g).toArray()) found.set(b.id, b)
  found.delete(book.id)
  return live([...found.values()])
}

/** Junta las lecturas abiertas de un libro en la que empezó antes. */
function joinOpenReadings(readings: Reading[]): Reading[] {
  const open = readings
    .filter((r) => r.result === 'ongoing')
    .sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999') || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  if (open.length < 2) return []
  const [keep, ...rest] = open as [Reading, ...Reading[]]
  const byDate = new Map<string, ProgressMark>()
  for (const p of open.flatMap((r) => r.progress)) {
    const prev = byDate.get(p.date)
    if (!prev || p.fraction > prev.fraction) byDate.set(p.date, p)
  }
  const progress = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date))
  return [{ ...keep, progress, updatedAt: stamp() }, ...rest.map((r) => ({ ...r, deleted: 1 as const, updatedAt: stamp() }))]
}

/** Revisa los libros afectados por lo que llegó del servidor. Devuelve cuántos cambió. */
export async function normalizeBooks(bookIds: Iterable<string>): Promise<number> {
  let changed = 0
  const done = new Set<string>()
  for (const id of bookIds) {
    if (done.has(id)) continue
    done.add(id)
    await db.transaction('rw', db.books, db.readings, async () => {
      let book = await db.books.get(id)
      if (!book) return
      if (book.deleted) {
        const heir = await adoptOrphans(book)
        if (!heir) return
        changed++
        book = await db.books.get(heir)
        // Se revisa el heredero aunque ya se hubiera revisado: ahora tiene más lecturas.
        if (!book || book.deleted) return
        done.add(heir)
      }
      const twins = await twinsOf(book)
      if (twins.length) {
        const kept = await mergeDuplicates(book, { twins })
        for (const t of twins) done.add(t.id)
        done.add(kept)
        changed++
        book = await db.books.get(kept)
        if (!book || book.deleted) return
      }
      if (book.match?.state === 'error' && book.workId && book.editionId && isUndecided(book as unknown as SyncRecord, 'match')) {
        book = { ...book, match: { ...book.match, state: 'matched' }, updatedAt: stamp() }
        await db.books.put(automatic(book))
        changed++
        book = (await db.books.get(book.id))!
      }
      const readings = live(await db.readings.where('bookId').equals(book.id).toArray())
      const joined = joinOpenReadings(readings)
      if (joined.length) {
        await db.readings.bulkPut(joined)
        changed++
      }
      const after = joined.length ? live(await db.readings.where('bookId').equals(book.id).toArray()) : readings
      const hasOpen = after.some((r) => r.result === 'ongoing')
      // Solo si no cuadra: un libro «Leyendo» sin lectura abierta, o con lectura abierta en otro estado.
      if (hasOpen !== (book.status === 'reading')) {
        const status = deduceStatus(book.status, after)
        if (status !== book.status) {
          await db.books.put({ ...book, status, updatedAt: stamp() })
          changed++
        }
      }
    })
  }
  return changed
}
