/**
 * Copias de los datos del usuario:
 *  - Exportar: JSON completo (para volver a importarlo) y CSV (hoja de cálculo).
 *  - Importar: la copia JSON de la 2.0, o el JSON que exportaba la v1
 *    (así se migra el único usuario de la v1).
 */
import { normalize } from '../catalog/text'
import { db } from '../db/db'
import { genreName, genresOf } from '../lib/genres'
import { newId, stamp } from '../db/repo'
import { today } from '../lib/dates'
import { DEFAULT_SETTINGS, SETTINGS_ID, type Book, type IsoDate, type Reading, type Settings, type Status } from '../lib/model'
import { clampRating } from '../lib/rating'
import { sortReadings } from '../lib/readings'
import { recordExport, recordRestore } from './reminder'
import { date, ISBN, sanitizeBook, sanitizeReading, sanitizeSettings, text } from './sanitize'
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

/**
 * Celda de CSV. Las que empiezan por = + - @ (o tabulador) se protegen con un
 * apóstrofo: si no, Excel o LibreOffice las ejecutarían como fórmulas (un
 * título o una nota preparados podrían hacerlo). Los números se dejan tal cual.
 */
export const csvCell = (v: unknown) => {
  let s = v === undefined || v === null ? '' : String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** Una fila por libro, con las lecturas resumidas en una columna. */
export function backupToCsv(b: Backup): string {
  const byBook = new Map<string, Reading[]>()
  for (const r of b.readings) byBook.set(r.bookId, [...(byBook.get(r.bookId) ?? []), r])
  const header = [
    'Título',
    'Autores',
    'Saga',
    'Número',
    'Géneros',
    'Estado',
    'Puntuación (1-10)',
    'Páginas',
    'Editorial',
    'Año de la edición',
    'Año original',
    'ISBN',
    'Añadido',
    'Última lectura terminada',
    'Lecturas',
    'Notas',
    'Open Library',
  ]
  const rows = b.books.map((book) => {
    const rs = sortReadings(byBook.get(book.id) ?? [])
    const lastEnd = rs
      .filter((r) => r.result === 'finished' && r.end)
      .map((r) => r.end!)
      .sort()
      .at(-1)
    return [
      book.title,
      book.authors.join(', '),
      book.series,
      book.seriesIndex,
      genresOf(book).map(genreName).join(', '),
      STATUS_LABEL[book.status],
      book.rating || '',
      book.pages,
      book.publisher,
      book.year,
      book.originalYear,
      book.isbn,
      book.addedAt,
      lastEnd,
      rs
        .map((r) => `${r.start ?? '?'} → ${r.end ?? (r.result === 'ongoing' ? 'en curso' : '?')} (${RESULT_LABEL[r.result].toLowerCase()})`)
        .join('; '),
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
  // Con margen: en algunos navegadores (Safari) la descarga empieza tarde.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Descarga la copia completa en JSON y apunta cuándo (para el recordatorio). Todas las copias salen de
 * aquí: Ajustes, el aviso de la Biblioteca y la pantalla de error.
 */
export async function downloadBackup(): Promise<void> {
  const b = await buildBackup()
  download(`incipit-${today()}.json`, JSON.stringify(b, null, 1), 'application/json')
  // La copia ya está descargada: que no se pueda apuntar la fecha no es un fallo de la copia.
  await recordExport().catch(() => undefined)
}

/* ---------------------------------------------------------- importar */

export interface BackupResult {
  added: number
  updated: number
  skipped: number
  /** Libros que se buscarán en el catálogo (los de la v1). */
  toMatch: number
  /** Registros que no se pudieron leer (dañados o incompletos): no se importan. */
  invalid?: number
}

export async function importBackup(text: string, today: IsoDate): Promise<BackupResult> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new BackupError('El archivo no es un JSON válido.')
  }
  if (Array.isArray(data)) return importV1(data, today)
  if (data && typeof data === 'object' && (data as Backup).format === BACKUP_FORMAT) return importV2(data as Backup, today)
  throw new BackupError('No es una copia de Incipit.')
}

/**
 * Copia de la 2.0: se funde registro a registro y gana el cambio más reciente
 * (lo mismo que hará la sincronización). Nunca borra lo que no está en la copia.
 */
async function importV2(b: Backup, today: IsoDate): Promise<BackupResult> {
  if (!Array.isArray(b.books) || !Array.isArray(b.readings)) throw new BackupError('La copia está incompleta.')
  if (typeof b.version === 'number' && b.version > BACKUP_VERSION) throw new BackupError('La copia es de una versión más nueva de Incipit.')
  const res: BackupResult = { added: 0, updated: 0, skipped: 0, toMatch: 0, invalid: 0 }
  // Todo pasa por la limpieza (sanitize.ts): una copia dañada o preparada no puede romper la app.
  const books = b.books.map((x) => sanitizeBook(x, today))
  const readings = b.readings.map((x) => sanitizeReading(x))
  res.invalid = books.filter((x) => !x).length + readings.filter((x) => !x).length
  // En un dispositivo sin libros (restaurar), la copia tiene todo lo que habrá: cuenta como la última.
  const restoring = !(await db.books.where('deleted').equals(0).count())
  await db.transaction('rw', db.books, db.readings, db.settings, async () => {
    for (const book of books) {
      if (!book) continue
      const cur = await db.books.get(book.id)
      if (!cur) res.added++
      else if (cur.updatedAt < book.updatedAt) res.updated++
      else {
        res.skipped++
        continue
      }
      await db.books.put(book)
    }
    for (const r of readings) {
      if (!r) continue
      const cur = await db.readings.get(r.id)
      if (!cur || cur.updatedAt < r.updatedAt) await db.readings.put(r)
    }
    const settings = b.settings ? sanitizeSettings(b.settings, DEFAULT_SETTINGS) : null
    if (settings) {
      const cur = await db.settings.get(SETTINGS_ID)
      // Sobre lo que hay: lo que la copia no trae (el país, en una antigua) se queda.
      if (!cur || cur.updatedAt < settings.updatedAt) await db.settings.put({ ...cur, ...settings })
    }
  })
  if (restoring && res.added && !res.invalid && typeof b.exportedAt === 'string') await recordRestore(b.exportedAt)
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
const v1Date = (s?: string): IsoDate | undefined => date(s?.slice(0, 10))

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
    status === 'read'
      ? [reading('finished', end)]
      : status === 'abandoned'
        ? [reading('abandoned', end)]
        : status === 'reading'
          ? [reading('ongoing', null)]
          : []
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

/** Un libro de la v1, con los tipos comprobados (los que no sirven se descartan). */
function v1Book(v: unknown): V1Book | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const title = text(o.title)
  if (!title) return null
  return {
    id: text(o.id, 100) ?? '',
    ref:
      o.ref && typeof o.ref === 'object' && typeof (o.ref as V1Book['ref'])!.id === 'string'
        ? { provider: String((o.ref as V1Book['ref'])!.provider), id: (o.ref as V1Book['ref'])!.id }
        : undefined,
    goodreadsId: text(o.goodreadsId, 30),
    title,
    authors: Array.isArray(o.authors)
      ? o.authors
          .map((a) => text(a, 200))
          .filter((a): a is string => !!a)
          .slice(0, 10)
      : undefined,
    series: text(o.series),
    seriesPosition: text(o.seriesPosition, 20),
    thumbnail: text(o.thumbnail, 500),
    isbn:
      typeof o.isbn === 'string' && ISBN.test(o.isbn.replace(/[-\s]/g, '').toUpperCase())
        ? o.isbn.replace(/[-\s]/g, '').toUpperCase()
        : undefined,
    year: text(o.year, 10),
    pageCount: typeof o.pageCount === 'number' && o.pageCount > 0 && o.pageCount < 50_000 ? Math.trunc(o.pageCount) : undefined,
    status: (['pendiente', 'leyendo', 'leido', 'cancelado'] as const).includes(o.status as V1Book['status'])
      ? (o.status as V1Book['status'])
      : 'pendiente',
    rating: typeof o.rating === 'number' ? o.rating : undefined,
    notes: text(o.notes, 50_000),
    addedAt: text(o.addedAt, 40),
    startedAt: text(o.startedAt, 40),
    finishedAt: text(o.finishedAt, 40),
  }
}

async function importV1(list: unknown[], today: IsoDate): Promise<BackupResult> {
  const valid = list.map(v1Book).filter((b): b is V1Book => !!b)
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
    const keys = [
      v.goodreadsId && `gr:${v.goodreadsId}`,
      v.ref?.provider === 'openlibrary' && `w:${v.ref.id}`,
      `t:${normalize(v.title)}|${normalize(v.authors?.[0] ?? '')}`,
    ].filter(Boolean) as string[]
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
