/**
 * Fundir libros duplicados en uno con todas sus lecturas. Lo usan el catálogo
 * (al emparejar un libro con una obra que ya estaba) y la sincronización (al
 * juntar las bibliotecas de dos dispositivos). Sin nada del catálogo, para que
 * la sincronización no lo cargue al arrancar.
 */
import { db } from './db'
import { automatic, byUser } from '../sync/clocks'
import { stamp } from './stamp'
import type { Book } from '../lib/model'
import { MANUAL_FIELDS, manualOf, marks } from '../lib/manual'
import { EDITION_FIELDS, EDITION_GROUP, pairOf, SERIES_GROUP } from '../lib/groups'
import { deduceStatus, sortReadings } from '../lib/readings'

/** El orden de los gemelos: el más antiguo en la biblioteca primero; si empatan, por id (igual en todos los dispositivos). */
export const byAge = (a: Book, b: Book): number => a.addedAt.localeCompare(b.addedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/**
 * Si ya hay otro libro de la misma obra, se funden en uno (el más antiguo en
 * la biblioteca) con todas las lecturas. Devuelve el id del que queda.
 *
 * La sincronización (src/sync/normalize.ts) pasa sus propios gemelos (también
 * los que comparten id de Goodreads). El orden es siempre estable (fecha de
 * alta y, si empatan, id): dos dispositivos que funden la misma pareja cada uno
 * por su cuenta (el catálogo, al emparejar) tienen que quedarse con el mismo
 * libro. Si cada uno borrara el otro, tras sincronizar desaparecerían los dos
 * (revisión independiente, 23-12-2026).
 */
export async function mergeDuplicates(book: Book, opts: { twins?: Book[] } = {}): Promise<string> {
  if (!book.workId && !opts.twins) return book.id
  const twins = opts.twins ?? (await db.books.where('workId').equals(book.workId!).toArray()).filter((b) => !b.deleted && b.id !== book.id)
  if (!twins.length) return book.id
  const all = [book, ...twins].sort(byAge)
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
  // Géneros: los puestos a mano mandan; si no, los automáticos que tengan alguno.
  const genres =
    all.find((b) => b.genres?.source === 'manual')?.genres ??
    all.find((b) => b.genres?.ids.length)?.genres ??
    all.find((b) => b.genres)?.genres
  // Lo escrito a mano en cualquiera de ellos se queda (si lo tienen dos, el del que queda), con su marca.
  // La saga puesta a mano y la edición fijada, enteras, las tenga quien las tenga (si las dos, el que queda).
  // Lo que viene de un gemelo cuenta como decidido ahora, todo junto (src/lib/groups.ts).
  const copied: string[] = []
  const take = (from: Book | undefined, fields: readonly string[], group: string[]): Partial<Book> => {
    if (!from || from === target) return {}
    copied.push(...group)
    return Object.fromEntries(fields.map((f) => [f, from[f as keyof Book]]))
  }
  const series = take(all.find((b) => b.seriesSource === 'manual'), SERIES_GROUP, SERIES_GROUP)
  const fixed = all.find((b) => b.editionPinned)
  const pinned = take(fixed, [...EDITION_FIELDS, 'editionPinned', 'editionId', 'coverId', 'workId', 'language'], EDITION_GROUP)
  const typed: Partial<Book> = {}
  for (const field of MANUAL_FIELDS) {
    const from = all.find((b) => manualOf(b).includes(field))
    if (!from) continue
    Object.assign(typed, { [field]: from[field] }, marks([field]))
    if (from !== target) copied.push(...pairOf(field))
  }
  // Lo que se copia de un gemelo y no lo escribió nadie va con reloj débil.
  const weak = [...(genres?.source === 'auto' ? ['genres'] : []), ...(typed.pages === undefined ? ['pages'] : [])]
  const merged: Book = {
    ...target,
    ...(genres ? { genres } : {}),
    status: deduceStatus(current, readings),
    rating: Math.max(...all.map((b) => b.rating)),
    notes,
    imported: review || privateNotes ? { review: review || undefined, privateNotes: privateNotes || undefined } : undefined,
    goodreadsIds: [...new Set(all.flatMap((b) => b.goodreadsIds ?? []))],
    // Con una edición fijada no se completan las páginas con las de otra.
    pages: fixed ? fixed.pages : (target.pages ?? others.find((b) => b.pages)?.pages),
    ...series,
    ...pinned,
    ...typed,
    updatedAt: stamp(),
  }
  await db.books.put(automatic(byUser(merged, copied), weak))
  await db.books.bulkPut(others.map((b) => ({ ...b, deleted: 1 as const, updatedAt: stamp() })))
  return target.id
}
