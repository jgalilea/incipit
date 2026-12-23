/**
 * Exportación oficial de Goodreads (CSV de «Export Library»). El RSS ya no se usa.
 *
 * Se trae: la nota (×2), el estado (los estantes tipo «abandonados» o «dnf»
 * pasan a Abandonado), la fecha de lectura y la de alta, el número de
 * relecturas (que se convierte en lecturas), el año original, el formato y
 * la reseña y las notas privadas (a las notas, marcadas como importadas).
 *
 * Goodreads no exporta la fecha de inicio: las lecturas importadas solo
 * tienen fecha de fin, y muchas ni eso.
 */
import { fromGoodreads } from '../lib/rating'
import type { IsoDate, Status } from '../lib/model'
import { isIsoDate } from '../lib/dates'
import { splitTitle } from '../catalog/text'

export interface GoodreadsRow {
  goodreadsId: string
  rawTitle: string
  title: string
  series?: string
  seriesIndex?: string
  authors: string[]
  isbn?: string
  rating: number
  publisher?: string
  binding?: string
  pages?: number
  year?: number
  originalYear?: number
  dateRead?: IsoDate
  dateAdded?: IsoDate
  shelves: string[]
  exclusiveShelf: string
  status: Status
  review?: string
  privateNotes?: string
  readCount: number
  /** Indicios de cómic o manga encontrados (hacen falta dos). */
  comicHints: string[]
}

export class ImportError extends Error {}

/** Analizador CSV: comillas, comas y saltos de línea dentro de un campo (el de la v1). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
    } else if (c === '"') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.some((v) => v !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some((v) => v !== '')) rows.push(row)
  return rows
}

/** Goodreads exporta los ISBN como `="9788401352836"`. */
export function cleanIsbn(value: string): string | undefined {
  const d = value.replace(/^="?|"?$/g, '').trim()
  return /^\d{9}[\dXx]$|^\d{13}$/.test(d) ? d.toUpperCase() : undefined
}

/** «2021/03/14» → «2021-03-14», sin pasar por Date (que desplazaría el día según el huso). */
export function cleanDate(value: string): IsoDate | undefined {
  const m = value.trim().match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/)
  if (!m) return undefined
  const iso = `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  return isIsoDate(iso) ? iso : undefined
}

const ABANDONED = /abandon|dnf|did-not-finish|did not finish|dropped|unfinished|no-terminad|sin-terminar|dejad/i

export function shelfToStatus(exclusive: string, shelves: string[]): Status {
  const all = [exclusive, ...shelves].join(' ').toLowerCase()
  if (ABANDONED.test(all)) return 'abandoned'
  if (exclusive === 'currently-reading') return 'reading'
  if (exclusive === 'read') return 'read'
  return 'toRead'
}

/** Reseñas de Goodreads: HTML sencillo con <br/>. Se pasan a texto. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
}

/* ----------------------------------------------------- cómics y manga */

const COMIC_PUBLISHERS =
  /\b(planeta c[oó]mic|planet manga|norma editorial|elex media|titan comics|humanoids|gutsoon|gustoon|zenda|ivrea|ecc ediciones|panini|viz media|shueisha|kodansha|shogakukan|glenat|gl[eé]nat|dargaud|dupuis|casterman|marvel|dc comics|image comics|dark horse|idw|boom! studios|milky way|arechi|tomodomo|ediciones la c[uú]pula|astiberri|salamandra graphic|reservoir gräfica|reservoir grafica|yen press|seven seas|tokyopop|square enix|hakusensha|akita shoten|kana|pika [eé]dition|delcourt|soleil|les humano[iï]des|fandogamia|ponent mon|dibbuks|nuevo nueve|diábolo|diabolo ediciones|editorial sapristi|la cúpula|ediciones babylon)\b/i
const COMIC_FORMATS = /comic|c[oó]mic|graphic novel|novela gr[aá]fica|manga|album|álbum|tank[oō]bon/i
const COMIC_SHELVES =
  /\b(comics?|c[oó]mics?|manga|manhwa|manhua|graphic-novels?|novela-grafica|novelas-graficas|bd|tebeos?|historietas?)\b/i
const COMIC_TITLE = /\b(vol\.|volume|tome|band|tomo|n[ºo°]\.?)\s*\d+|#\d+:|\b(manga|c[oó]mic|graphic novel|novela gr[aá]fica)\b/i
// Sagas de novela con «Vol. n» en el título: no son cómics.
const NOVEL_SERIES = /(saga|ciclo|cr[oó]nica|archivo|chronicle|cantos|diaries|files)/i

/**
 * Indicios de cómic o manga en una fila del CSV. Hacen falta dos: uno solo da
 * falsos positivos (el título con «Vol. 2» de una novela, una editorial que
 * también publica novela…).
 */
export function comicHints(r: { rawTitle: string; publisher?: string; binding?: string; shelves: string[] }): string[] {
  const hints: string[] = []
  if (COMIC_PUBLISHERS.test(r.publisher ?? '')) hints.push('editorial')
  if (COMIC_FORMATS.test(r.binding ?? '')) hints.push('formato')
  if (r.shelves.some((s) => COMIC_SHELVES.test(s))) hints.push('estante')
  if (COMIC_TITLE.test(r.rawTitle) && !NOVEL_SERIES.test(r.rawTitle)) hints.push('título')
  return hints
}

export const isComic = (hints: string[]) => hints.length >= 2

/* ------------------------------------------------------------- lectura */

/** Número entero dentro de un margen; si no lo es (o es 0), undefined. */
function bounded(v: string | undefined, min: number, max: number): number | undefined {
  const n = Math.trunc(Number(v))
  return Number.isFinite(n) && n !== 0 && n >= min && n <= max ? n : undefined
}

export function parseGoodreadsCsv(text: string): GoodreadsRow[] {
  const rows = parseCsv(text)
  if (rows.length < 2) throw new ImportError('El archivo está vacío o no tiene filas de libros.')
  const header = rows[0]!.map((h) => h.trim().toLowerCase())
  const col = (name: string) => header.indexOf(name.toLowerCase())
  if (col('Title') === -1 || col('Author') === -1) {
    throw new ImportError('No parece la exportación de Goodreads: faltan las columnas «Title» y «Author».')
  }
  const idx = {
    id: col('Book Id'),
    title: col('Title'),
    author: col('Author'),
    extra: col('Additional Authors'),
    isbn: col('ISBN'),
    isbn13: col('ISBN13'),
    rating: col('My Rating'),
    publisher: col('Publisher'),
    binding: col('Binding'),
    pages: col('Number of Pages'),
    year: col('Year Published'),
    original: col('Original Publication Year'),
    dateRead: col('Date Read'),
    dateAdded: col('Date Added'),
    shelves: col('Bookshelves'),
    exclusive: col('Exclusive Shelf'),
    review: col('My Review'),
    notes: col('Private Notes'),
    readCount: col('Read Count'),
  }
  const at = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '')

  const out: GoodreadsRow[] = []
  for (const row of rows.slice(1)) {
    const rawTitle = at(row, idx.title)
    if (!rawTitle) continue
    const { title, series, seriesIndex } = splitTitle(rawTitle)
    const authors = [at(row, idx.author), ...at(row, idx.extra).split(',')].map((a) => a.replace(/\s+/g, ' ').trim()).filter(Boolean)
    const shelves = at(row, idx.shelves)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    const exclusiveShelf = at(row, idx.exclusive)
    const status = shelfToStatus(exclusiveShelf, shelves)
    const parsed = {
      goodreadsId: at(row, idx.id) || `${title}|${authors[0] ?? ''}`,
      rawTitle,
      title,
      series,
      seriesIndex,
      authors,
      isbn: cleanIsbn(at(row, idx.isbn13)) ?? cleanIsbn(at(row, idx.isbn)),
      rating: fromGoodreads(Number(at(row, idx.rating)) || 0),
      publisher: at(row, idx.publisher) || undefined,
      binding: at(row, idx.binding) || undefined,
      pages: bounded(at(row, idx.pages), 1, 50_000),
      year: bounded(at(row, idx.year), 1, 2100),
      originalYear: bounded(at(row, idx.original), -3000, 2100),
      dateRead: cleanDate(at(row, idx.dateRead)),
      dateAdded: cleanDate(at(row, idx.dateAdded)),
      shelves,
      exclusiveShelf,
      status,
      review: htmlToText(at(row, idx.review)) || undefined,
      privateNotes: at(row, idx.notes) || undefined,
      // Acotado: un «1e9» en un CSV dañado colgaba la pestaña al crear las lecturas.
      readCount: bounded(at(row, idx.readCount), 0, 50) ?? 0,
    }
    out.push({ ...parsed, comicHints: comicHints(parsed) })
  }
  if (!out.length) throw new ImportError('El CSV no contiene ningún libro.')
  return out
}
