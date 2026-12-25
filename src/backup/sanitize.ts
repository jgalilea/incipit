/**
 * Limpieza de lo que entra desde fuera (copias JSON de Incipit): una copia
 * dañada, editada a mano o preparada a propósito no puede meter datos que
 * rompan la app (un `authors` que no es lista, un estado inventado, fechas
 * imposibles…) ni ids raros que acaben en URLs o consultas a Wikidata.
 * Lo que no se puede arreglar se descarta (y se cuenta).
 *
 * Dos modos:
 * - **Copias** (por defecto): además, se normaliza (espacios, ISBN con guiones,
 *   topes de listas…).
 * - **Sincronización** (`{ sync: true }`): lo que llega de otro dispositivo lo
 *   escribió esta misma app, así que solo se comprueba que sea seguro (tipos, ids,
 *   tamaños con margen) y **no se cambia nada que la app pueda escribir**. Si se
 *   recortara (los espacios del final de una nota, el autor 11.º…), lo de aquí y lo
 *   del servidor no coincidirían nunca: la nota no llegaba y la sincronización daba
 *   vueltas sin fin (revisión independiente, 24-12-2026). Hay una prueba que pasa
 *   por aquí registros de todo tipo escritos por la app y exige que salgan iguales.
 */
import { isCountryId } from '../lib/countries'
import { isIsoDate } from '../lib/dates'
import { isGenreId, MAX_GENRES } from '../lib/genres'
import { readMarks } from '../lib/manual'
import type { AccentId, Book, BookGenres, IsoDate, MatchInfo, ProgressMark, Reading, ReadingResult, Settings, Status, Theme } from '../lib/model'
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

export interface SanitizeMode {
  /** Lo que llega de la sincronización: comprobar sin cambiar (ver arriba). */
  sync?: boolean
}

/** Topes del modo sincronización: holgados (un registro no pasa de 64 KB en el servidor). */
const SYNC_TEXT = 70_000

/** Texto de la sincronización: tal cual (sin recortar espacios), con un tope holgado. */
const keep = (v: unknown, max = SYNC_TEXT): string | undefined => (typeof v === 'string' ? v.slice(0, max) : undefined)

/** Un sí o no: en copias, solo cuenta el sí; en la sincronización, tal cual. */
const flag = (v: unknown, m: SanitizeMode): boolean | undefined => (m.sync ? (typeof v === 'boolean' ? v : undefined) : v === true || undefined)

/** Fecha válida y razonable (de 1900 a 2100): fuera de eso, el resumen recorrería años de días en cada cálculo. */
export function date(v: unknown): IsoDate | undefined {
  return isIsoDate(v) && v >= '1900-01-01' && v <= '2100-12-31' ? v : undefined
}

export const WORK_ID = /^OL\d+W$/
export const EDITION_ID = /^OL\d+M$/
export const ISBN = /^(\d{9}[\dX]|\d{13})$/

const strings = (v: unknown, maxItems: number, max = 200, m: SanitizeMode = {}): string[] =>
  Array.isArray(v)
    ? m.sync
      ? v.filter((x): x is string => typeof x === 'string').slice(0, maxItems * 10)
      : v
          .map((x) => text(x, max))
          .filter((x): x is string => !!x)
          .slice(0, maxItems)
    : []

function match(v: unknown, m: SanitizeMode): MatchInfo | undefined {
  if (!isObj(v)) return undefined
  const state = oneOf(v.state, MATCH_STATES)
  if (!state) return undefined
  const out: MatchInfo = {
    state,
    confidence: oneOf(v.confidence, ['high', 'medium', 'low'] as const),
    via: oneOf(v.via, ['isbn', 'search', 'known'] as const),
    reviewed: flag(v.reviewed, m),
    attempts: int(v.attempts, 0, 100),
    sourceTitle: m.sync ? keep(v.sourceTitle) : text(v.sourceTitle),
    sourceAuthor: m.sync ? keep(v.sourceAuthor) : text(v.sourceAuthor),
  }
  for (const k of Object.keys(out) as (keyof MatchInfo)[]) if (out[k] === undefined) delete out[k]
  return out
}

function genres(v: unknown, m: SanitizeMode): BookGenres | undefined {
  if (!isObj(v) || !Array.isArray(v.ids)) return undefined
  const source = oneOf(v.source, ['auto', 'manual'] as const)
  if (!source) return undefined
  // En la sincronización, tal cual (también un género de una versión más nueva: la app lo ignora al mostrar).
  const ids = m.sync
    ? v.ids.filter((x): x is string => typeof x === 'string' && x.length <= 40).slice(0, MAX_GENRES * 4)
    : [...new Set(v.ids.filter(isGenreId))].slice(0, MAX_GENRES)
  return { ids: ids as BookGenres['ids'], source }
}

/** Un libro de una copia (o de la sincronización), limpio; null si no tiene lo mínimo (id y título). */
export function sanitizeBook(v: unknown, today: IsoDate, m: SanitizeMode = {}): Book | null {
  if (!isObj(v)) return null
  const t = (x: unknown, max?: number) => (m.sync ? keep(x) : text(x, max))
  const id = text(v.id, 100)
  if (m.sync && id !== v.id) return null
  const title = t(v.title)
  if (!id || !title?.trim()) return null
  const isbn = typeof v.isbn === 'string' ? v.isbn.replace(/[-\s]/g, '').toUpperCase() : undefined
  const imported = isObj(v.imported)
    ? { review: t(v.imported.review, 20_000), privateNotes: t(v.imported.privateNotes, 20_000) }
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
    authors: strings(v.authors, 10, 200, m),
    series: t(v.series),
    seriesIndex: t(v.seriesIndex, 20),
    pages: int(v.pages, 1, 50_000),
    coverId: int(v.coverId, 1, Number.MAX_SAFE_INTEGER),
    // En la sincronización, el ISBN tal cual lo guardó la app (con guiones si los traía), si es válido.
    isbn: isbn && ISBN.test(isbn) ? (m.sync && /^[\dXx\s-]+$/.test(v.isbn as string) ? (v.isbn as string) : isbn) : undefined,
    publisher: t(v.publisher),
    year: int(v.year, 1, 2100),
    originalYear: int(v.originalYear, -3000, 2100),
    status: oneOf(v.status, STATUSES) ?? 'toRead',
    rating: clampRating(typeof v.rating === 'number' ? v.rating : 0),
    notes: t(v.notes, 50_000) ?? '',
    imported: imported && (imported.review || imported.privateNotes) ? imported : undefined,
    progressUnit: oneOf(v.progressUnit, ['percent', 'pages'] as const) ?? null,
    addedAt: date(v.addedAt) ?? today,
    source: oneOf(v.source, SOURCES) ?? 'manual',
    goodreadsIds: Array.isArray(v.goodreadsIds) ? strings(v.goodreadsIds, 20, 30, m) : undefined,
    goodreadsFormat: t(v.goodreadsFormat, 60),
    match: match(v.match, m),
    isComic: flag(v.isComic, m),
    seriesSource: oneOf(v.seriesSource, ['goodreads', 'wikidata', 'openlibrary', 'manual'] as const),
    genres: genres(v.genres, m),
    ...readMarks(v),
    countries: Array.isArray(v.countries) ? strings(v.countries, 10, 80, m) : undefined,
    enrichedAt: int(v.enrichedAt, 0, Number.MAX_SAFE_INTEGER),
    dataReviewed: flag(v.dataReviewed, m),
  }
  // Sin claves con undefined (IndexedDB las guardaría igual, pero así las copias quedan limpias).
  for (const k of Object.keys(book) as (keyof Book)[]) if (book[k] === undefined) delete book[k]
  return book
}

/** Una lectura de una copia (o de la sincronización), limpia; null si no se puede arreglar. */
export function sanitizeReading(v: unknown, m: SanitizeMode = {}): Reading | null {
  if (!isObj(v)) return null
  const id = text(v.id, 100)
  const bookId = text(v.bookId, 100)
  const result = oneOf(v.result, RESULTS)
  if (!id || !bookId || !result) return null
  if (m.sync && (id !== v.id || bookId !== v.bookId)) return null
  let start = date(v.start) ?? null
  let end = result === 'ongoing' ? null : (date(v.end) ?? null)
  // En copias se arreglan unas fechas al revés; en la sincronización, tal cual (no rompen nada).
  if (!m.sync && start && end && start > end) [start, end] = [end, start]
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

/**
 * Los ajustes de una copia o de la sincronización, limpios: solo lo que traen y vale. Lo que falte no
 * se rellena (el valor de siempre se pone al leer): así no pisa lo elegido en otro sitio.
 */
export function sanitizeSettings(v: unknown, defaults: Settings): Settings | null {
  if (!isObj(v)) return null
  const chosen = {
    accent: oneOf(v.accent, ACCENTS),
    theme: oneOf(v.theme, THEMES),
    defaultUnit: oneOf(v.defaultUnit, ['percent', 'pages'] as const),
    country: isCountryId(v.country) ? v.country : undefined,
  }
  return {
    id: defaults.id,
    deleted: 0,
    updatedAt: int(v.updatedAt, 0, Number.MAX_SAFE_INTEGER) ?? 0,
    ...Object.fromEntries(Object.entries(chosen).filter(([, x]) => x !== undefined)),
  } as Settings
}
