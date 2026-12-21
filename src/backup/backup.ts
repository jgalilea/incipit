/**
 * Copias de los datos del usuario:
 *  - Exportar: JSON completo (para volver a importarlo) y CSV (hoja de cálculo).
 *  - Importar: la copia JSON de la 2.0, o el JSON que exportaba la v1
 *    (así se migra el único usuario de la v1).
 */
import { normalize } from '../catalog/text'
import { db } from '../db/db'
import { newId, stamp } from '../db/repo'
import { isIsoDate } from '../lib/dates'
import { SETTINGS_ID, type Book, type IsoDate, type Reading, type Settings, type Status } from '../lib/model'
import { clampRating } from '../lib/rating'
import { sortReadings } from '../lib/readings'
import { RESULT_LABEL, STATUS_LABEL } from '../strings'

export const BACKUP_FORMAT = 'incipit-backup'
export const BACKUP_VERSION = 2

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  books: Book[]
  readings: Reading[]
  settings?: Settings
}

export class BackupError extends Error {}

export async function buildBackup(): Promise<Backup> {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    books: await db.books.where('deleted').equals(0).toArray(),
    readings: await db.readings.where('deleted').equals(0).toArray(),
    settings: await db.settings.get(SETTINGS_ID),
  }
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v)
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Una fila por libro, con las lecturas resumidas en una columna. */
export function backupToCsv(b: Backup): string {
  const byBook = new Map<string, Reading[]>()
  for (const r of b.readings) byBook.set(r.bookId, [...(byBook.get(r.bookId) ?? []), r])
  const header = ['Título', 'Autores', 'Saga', 'Número', 'Estado', 'Puntuación (1-10)', 'Páginas', 'Editorial', 'Año de la edición', 'Año original', 'ISBN', 'Añadido', 'Última lectura terminada', 'Lecturas', 'Notas', 'Open Library']
  const rows = b.books.map((book) => {
    const rs = sortReadings(byBook.get(book.id) ?? [])
    const lastEnd = rs.filter((r) => r.result === 'finished' && r.end).map((r) => r.end!).sort().at(-1)
    return [
      book.title,
      book.authors.join(', '),
      book.series,
      book.seriesIndex,
      STATUS_LABEL[book.status],
      book.rating || '',
      book.pages,
      book.publisher,
      book.year,
      book.originalYear,
      book.isbn,
      book.addedAt,
      lastEnd,
      rs.map((r) => `${r.start ?? '?'} → ${r.end ?? (r.result === 'ongoing' ? 'en curso' : '?')} (${RESULT_LABEL[r.result].toLowerCase()})`).join('; '),
      book.notes,
      book.workId ? `https://openlibrary.org/works/${book.workId}` : '',
    ]
  })
  // BOM para que Excel abra bien las tildes.
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function download(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/* ---------------------------------------------------------- importar */

export interface BackupResult {
  added: number
  updated: number
  skipped: number
  /** Libros que se buscarán en el catálogo (los de la v1). */
  toMatch: number
}

export async function importBackup(text: string, today: IsoDate): Promise<BackupResult> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new BackupError('El archivo no es un JSON válido.')
  }
  if (Array.isArray(data)) return importV1(data, today)
  if (data && typeof data === 'object' && (data as Backup).format === BACKUP_FORMAT) return importV2(data as Backup)
  throw new BackupError('No es una copia de Incipit.')
}

/**
 * Copia de la 2.0: se funde registro a registro y gana el cambio más reciente
 * (lo mismo que hará la sincronización). Nunca borra lo que no está en la copia.
 */
async function importV2(b: Backup): Promise<BackupResult> {
  if (!Array.isArray(b.books) || !Array.isArray(b.readings)) throw new BackupError('La copia está incompleta.')
  if (b.version > BACKUP_VERSION) throw new BackupError('La copia es de una versión más nueva de Incipit.')
  const res: BackupResult = { added: 0, updated: 0, skipped: 0, toMatch: 0 }
  await db.transaction('rw', db.books, db.readings, db.settings, async () => {
    for (const book of b.books) {
      if (!book?.id || !book.title) continue
      const cur = await db.books.get(book.id)
      if (!cur) res.added++
      else if (cur.updatedAt < book.updatedAt) res.updated++
      else {
        res.skipped++
        continue
      }
      await db.books.put(book)
    }
    for (const r of b.readings) {
      if (!r?.id || !r.bookId) continue
      const cur = await db.readings.get(r.id)
      if (!cur || cur.updatedAt < r.updatedAt) await db.readings.put(r)
    }
    if (b.settings) {
      const cur = await db.settings.get(SETTINGS_ID)
      if (!cur || cur.updatedAt < b.settings.updatedAt) await db.settings.put({ ...b.settings, id: SETTINGS_ID })
    }
  })
  return res
}

/** Un libro tal como lo guardaba la v1 (src/types.ts de main). */
interface V1Book {
  id: string
  ref?: { provider: string; id: string }
  goodreadsId?: string
  title: string
  authors?: string[]
  series?: string
  seriesPosition?: string
  thumbnail?: string
  isbn?: string
  year?: string
  pageCount?: number
  status: 'pendiente' | 'leyendo' | 'leido' | 'cancelado'
  rating?: number
  notes?: string
  addedAt?: string
  startedAt?: string
  finishedAt?: string
}

const V1_STATUS: Record<V1Book['status'], Status> = { pendiente: 'toRead', leyendo: 'reading', leido: 'read', cancelado: 'abandoned' }

/** Fecha de la v1 (ISO completo, anclado a mediodía UTC) → AAAA-MM-DD. */
const v1Date = (s?: string): IsoDate | undefined => {
  const d = s?.slice(0, 10)
  return d && isIsoDate(d) ? d : undefined
}

export function fromV1(v: V1Book, today: IsoDate): { book: Book; readings: Reading[] } {
  const id = newId()
  const status = V1_STATUS[v.status] ?? 'toRead'
  const coverId = Number(v.thumbnail?.match(/covers\.openlibrary\.org\/b\/id\/(\d+)/)?.[1]) || undefined
  const workId = v.ref?.provider === 'openlibrary' && /^OL\d+W$/.test(v.ref.id) ? v.ref.id : undefined
  const start = v1Date(v.startedAt) ?? null
  const end = v1Date(v.finishedAt) ?? null
  const reading = (result: Reading['result'], e: IsoDate | null): Reading => ({
    id: newId(),
    bookId: id,
    start,
    end: e,
    result,
    progress: [],
    updatedAt: stamp(),
    deleted: 0,
  })
  const readings =
    status === 'read' ? [reading('finished', end)] : status === 'abandoned' ? [reading('abandoned', end)] : status === 'reading' ? [reading('ongoing', null)] : []
  return {
    book: {
      id,
      updatedAt: stamp(),
      deleted: 0,
      workId,
      editionPinned: false,
      language: 'es',
      title: v.title,
      authors: v.authors ?? [],
      series: v.series,
      seriesIndex: v.seriesPosition,
      pages: v.pageCount,
      coverId,
      isbn: v.isbn,
      year: Number(v.year) || undefined,
      status,
      // La v1 puntuaba de 0 a 5.
      rating: clampRating((v.rating ?? 0) * 2),
      notes: v.notes ?? '',
      progressUnit: null,
      addedAt: v1Date(v.addedAt) ?? today,
      source: 'v1',
      goodreadsIds: v.goodreadsId ? [v.goodreadsId] : undefined,
      // Se buscan en el catálogo para elegir su edición principal en español.
      match: { state: 'pending', attempts: 0, sourceTitle: v.title, sourceAuthor: v.authors?.[0], reviewed: !!workId },
    },
    readings,
  }
}

async function importV1(list: unknown[], today: IsoDate): Promise<BackupResult> {
  const valid = list.filter((b): b is V1Book => !!b && typeof b === 'object' && 'title' in b && 'status' in b && !!(b as V1Book).title)
  if (!valid.length) throw new BackupError('El archivo no contiene ningún libro reconocible.')
  // Reimportar no duplica: se reconoce el libro por su id de Goodreads, su obra o su título y autor.
  const live = await db.books.where('deleted').equals(0).toArray()
  const known = new Set<string>()
  for (const b of live) {
    for (const g of b.goodreadsIds ?? []) known.add(`gr:${g}`)
    if (b.workId) known.add(`w:${b.workId}`)
    known.add(`t:${normalize(b.title)}|${normalize(b.authors[0] ?? '')}`)
    if (b.match?.sourceTitle) known.add(`t:${normalize(b.match.sourceTitle)}|${normalize(b.match.sourceAuthor ?? '')}`)
  }
  const res: BackupResult = { added: 0, updated: 0, skipped: 0, toMatch: 0 }
  const books: Book[] = []
  const readings: Reading[] = []
  for (const v of valid) {
    const keys = [v.goodreadsId && `gr:${v.goodreadsId}`, v.ref?.provider === 'openlibrary' && `w:${v.ref.id}`, `t:${normalize(v.title)}|${normalize(v.authors?.[0] ?? '')}`].filter(Boolean) as string[]
    if (keys.some((k) => known.has(k))) {
      res.skipped++
      continue
    }
    keys.forEach((k) => known.add(k))
    const x = fromV1(v, today)
    books.push(x.book)
    readings.push(...x.readings)
    res.added++
    res.toMatch++
  }
  await db.transaction('rw', db.books, db.readings, async () => {
    await db.books.bulkPut(books)
    await db.readings.bulkPut(readings)
  })
  return res
}
