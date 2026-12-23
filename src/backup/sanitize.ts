/**
 * Limpieza de lo que entra desde fuera (copias JSON de Incipit): una copia
 * dañada, editada a mano o preparada a propósito no puede meter datos que
 * rompan la app (un `authors` que no es lista, un estado inventado, fechas
 * imposibles…) ni ids raros que acaben en URLs o consultas a Wikidata.
 * Lo que no se puede arreglar se descarta (y se cuenta).
 */
import { isIsoDate } from '../lib/dates'
import type { AccentId, Book, IsoDate, MatchInfo, ProgressMark, Reading, ReadingResult, Settings, Status, Theme } from '../lib/model'
import { clampRating } from '../lib/rating'

const STATUSES: readonly Status[] = ['reading', 'toRead', 'read', 'abandoned']
const RESULTS: readonly ReadingResult[] = ['ongoing', 'finished', 'abandoned']
const SOURCES: readonly Book['source'][] = ['search', 'manual', 'goodreads', 'v1']
const MATCH_STATES: readonly MatchInfo['state'][] = ['pending', 'matched', 'notFound', 'error']
const ACCENTS: readonly AccentId[] = ['blue', 'red', 'orange', 'yellow', 'green', 'violet', 'pink', 'black']
const THEMES: readonly Theme[] = ['auto', 'light', 'dark']

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | undefined => (list.includes(v as T) ? (v as T) : undefined)

/** Texto recortado (o undefined si no es texto o queda vacío). */
export function text(v: unknown, max = 500): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim().slice(0, max)
  return t || undefined
}

const int = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? Math.trunc(v) : undefined

const pattern = (v: unknown, re: RegExp): string | undefined => (typeof v === 'string' && re.test(v) ? v : undefined)

/** Fecha válida y razonable (de 1900 a 2100): fuera de eso, el resumen recorrería años de días en cada cálculo. */
export function date(v: unknown): IsoDate | undefined {
  return isIsoDate(v) && v >= '1900-01-01' && v <= '2100-12-31' ? v : undefined
}

export const WORK_ID = /^OL\d+W$/
export const EDITION_ID = /^OL\d+M$/
export const ISBN = /^(\d{9}[\dX]|\d{13})$/

const strings = (v: unknown, maxItems: number, max = 200): string[] =>
  Array.isArray(v)
    ? v
        .map((x) => text(x, max))
        .filter((x): x is string => !!x)
        .slice(0, maxItems)
    : []

function match(v: unknown): MatchInfo | undefined {
  if (!isObj(v)) return undefined
  const state = oneOf(v.state, MATCH_STATES)
  if (!state) return undefined
  return {
    state,
    confidence: oneOf(v.confidence, ['high', 'medium', 'low'] as const),
    via: oneOf(v.via, ['isbn', 'search', 'known'] as const),
    reviewed: v.reviewed === true || undefined,
    attempts: int(v.attempts, 0, 100),
    sourceTitle: text(v.sourceTitle),
    sourceAuthor: text(v.sourceAuthor),
  }
}

/** Un libro de una copia, limpio; null si no tiene lo mínimo (id y título). */
export function sanitizeBook(v: unknown, today: IsoDate): Book | null {
  if (!isObj(v)) return null
  const id = text(v.id, 100)
  const title = text(v.title)
  if (!id || !title) return null
  const isbn = typeof v.isbn === 'string' ? v.isbn.replace(/[-\s]/g, '').toUpperCase() : undefined
  const imported = isObj(v.imported)
    ? { review: text(v.imported.review, 20_000), privateNotes: text(v.imported.privateNotes, 20_000) }
    : undefined
  const book: Book = {
    id,
    updatedAt: int(v.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0,
    deleted: v.deleted === 1 ? 1 : 0,
    workId: pattern(v.workId, WORK_ID),
    editionId: pattern(v.editionId, EDITION_ID),
    editionPinned: v.editionPinned === true,
    language: v.language === 'original' ? 'original' : 'es',
    title,
    authors: strings(v.authors, 10),
    series: text(v.series),
    seriesIndex: text(v.seriesIndex, 20),
    pages: int(v.pages, 1, 50_000),
    coverId: int(v.coverId, 1, Number.MAX_SAFE_INTEGER),
    isbn: isbn && ISBN.test(isbn) ? isbn : undefined,
    publisher: text(v.publisher),
    year: int(v.year, 1, 2100),
    originalYear: int(v.originalYear, -3000, 2100),
    status: oneOf(v.status, STATUSES) ?? 'toRead',
    rating: clampRating(typeof v.rating === 'number' ? v.rating : 0),
    notes: text(v.notes, 50_000) ?? '',
    imported: imported && (imported.review || imported.privateNotes) ? imported : undefined,
    progressUnit: oneOf(v.progressUnit, ['percent', 'pages'] as const) ?? null,
    addedAt: date(v.addedAt) ?? today,
    source: oneOf(v.source, SOURCES) ?? 'manual',
    goodreadsIds: Array.isArray(v.goodreadsIds) ? strings(v.goodreadsIds, 20, 30) : undefined,
    goodreadsFormat: text(v.goodreadsFormat, 60),
    match: match(v.match),
    isComic: v.isComic === true || undefined,
    seriesSource: oneOf(v.seriesSource, ['goodreads', 'wikidata', 'manual'] as const),
    countries: Array.isArray(v.countries) ? strings(v.countries, 10, 80) : undefined,
    enrichedAt: int(v.enrichedAt, 0, Number.MAX_SAFE_INTEGER),
    dataReviewed: v.dataReviewed === true || undefined,
  }
  // Sin claves con undefined (IndexedDB las guardaría igual, pero así las copias quedan limpias).
  for (const k of Object.keys(book) as (keyof Book)[]) if (book[k] === undefined) delete book[k]
  return book
}

/** Una lectura de una copia, limpia; null si no se puede arreglar. */
export function sanitizeReading(v: unknown): Reading | null {
  if (!isObj(v)) return null
  const id = text(v.id, 100)
  const bookId = text(v.bookId, 100)
  const result = oneOf(v.result, RESULTS)
  if (!id || !bookId || !result) return null
  let start = date(v.start) ?? null
  let end = result === 'ongoing' ? null : (date(v.end) ?? null)
  if (start && end && start > end) [start, end] = [end, start]
  const progress: ProgressMark[] = Array.isArray(v.progress)
    ? v.progress
        .filter(isObj)
        .map((p) => ({
          date: date(p.date),
          fraction: typeof p.fraction === 'number' && Number.isFinite(p.fraction) ? Math.min(1, Math.max(0, p.fraction)) : undefined,
        }))
        .filter((p): p is ProgressMark => !!p.date && p.fraction !== undefined)
        .slice(0, 2000)
    : []
  return {
    id,
    bookId,
    start,
    end,
    result,
    progress,
    updatedAt: int(v.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0,
    deleted: v.deleted === 1 ? 1 : 0,
  }
}

/** Los ajustes de una copia, limpios (lo que no valga, el valor de siempre). */
export function sanitizeSettings(v: unknown, defaults: Settings): Settings | null {
  if (!isObj(v)) return null
  return {
    ...defaults,
    updatedAt: int(v.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0,
    accent: oneOf(v.accent, ACCENTS) ?? defaults.accent,
    theme: oneOf(v.theme, THEMES) ?? defaults.theme,
    defaultUnit: oneOf(v.defaultUnit, ['percent', 'pages'] as const) ?? defaults.defaultUnit,
  }
}
