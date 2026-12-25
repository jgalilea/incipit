/**
 * Estadísticas de un periodo (fase 4). Módulo puro, sobre las mismas lecturas que el resumen
 * (`summarize`), así que las dos pestañas cuentan lo mismo.
 *
 * Qué cuenta cada cifra:
 * - **Libros** (distintos, aunque se hayan leído dos veces en el periodo): géneros, ficción y no
 *   ficción, longitud, notas, autores, décadas y abandonados.
 * - **Lecturas**: el ritmo (cada lectura tiene sus días), solo las que tienen inicio y fin.
 * - **Pendientes**: los libros pendientes de hoy, sea cual sea el periodo.
 *
 * En «Siempre» entran las lecturas sin fecha en todo menos en el ritmo.
 */
import { daysBetween, today as todayOf } from './dates'
import { byMainGenre, GENRES, genresOf, type GenreId } from './genres'
import type { Book, IsoDate, Reading } from './model'
import { periodRange, stepSeason, summarize, type Period } from './stats'

/** Ficción, no ficción, principal juvenil o infantil (no es de ninguna de las dos) y sin género. */
export type GenreGroup = 'fiction' | 'nonfiction' | 'audience' | 'none'
export const GENRE_GROUP_KEYS: readonly GenreGroup[] = ['fiction', 'nonfiction', 'audience', 'none']

export type Length = 'short' | 'medium' | 'long'
export const LENGTHS: readonly Length[] = ['short', 'medium', 'long']

/** Antes de 1950, todo junto; después, por décadas (el año en que empieza). */
export const OLDEST_DECADE = 1940

export const TOP_AUTHORS = 5

export interface Timed {
  book: Book
  days: number
}

export interface Insights {
  /** Libros distintos terminados en el periodo. */
  books: Book[]
  /** De ellos, los que no tienen fecha de lectura (solo en «Siempre»). */
  undated: number
  genres: { id: GenreId; books: Book[] }[]
  groups: Record<GenreGroup, Book[]>
  lengths: Record<Length, Book[]>
  withoutPages: number
  pace: {
    /** Lecturas con inicio y fin. */
    readings: number
    daysPerBook: number | null
    pagesPerDay: number | null
    fastest: Timed | null
    slowest: Timed | null
  }
  /** Por nota, de la más alta a la más baja; solo las que hay. */
  ratings: { rating: number; books: Book[] }[]
  unrated: number
  average: number | null
  /** Todos, del más leído al menos (si empatan, por nombre). La pantalla enseña `TOP_AUTHORS`. */
  authors: { name: string; books: Book[] }[]
  /** Por década de la primera publicación, de antigua a reciente; `decade` es OLDEST_DECADE para «antes de 1950». */
  decades: { decade: number; books: Book[] }[]
  /** Libros sin año de primera publicación (el de la edición no vale). */
  withoutYear: number
  abandoned: {
    books: Book[]
    /** Por dónde iban de media (0-1), solo con las lecturas que tenían progreso anotado. */
    progress: number | null
  }
}

/** El periodo anterior del mismo tipo; null con «Fechas» y «Siempre», que no se comparan. */
export function previousPeriod(p: Period): Period | null {
  switch (p.kind) {
    case 'year':
      return { kind: 'year', year: p.year - 1 }
    case 'month':
      return p.month === 1 ? { kind: 'month', year: p.year - 1, month: 12 } : { kind: 'month', year: p.year, month: p.month - 1 }
    case 'season':
      return { kind: 'season', ...stepSeason(p, -1) }
    default:
      return null
  }
}

const collator = new Intl.Collator('es', { sensitivity: 'base' })
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

const groupOf = (b: Book): GenreGroup => {
  const main = genresOf(b)[0]
  return main ? GENRES.find((g) => g.id === main)!.group : 'none'
}

const lengthOf = (pages: number): Length => (pages < 300 ? 'short' : pages < 500 ? 'medium' : 'long')

export function insights(books: Book[], readings: Map<string, Reading[]>, p: Period, today: IsoDate = todayOf()): Insights {
  const summary = summarize(books, readings, p, today)
  const finished = [...new Map(summary.entries.map((e) => [e.book.id, e.book])).values()]
  const by = <K extends string>(keys: readonly K[], of: (b: Book) => K | undefined) =>
    Object.fromEntries(keys.map((k) => [k, finished.filter((b) => of(b) === k)])) as Record<K, Book[]>

  // Ritmo: con las dos fechas y en orden (una lectura con las fechas al revés no dice cuánto duró).
  const timed = summary.entries.flatMap(({ book, reading: r }) =>
    r.start && r.end && r.start <= r.end ? [{ book, days: daysBetween(r.start, r.end) }] : [],
  )
  const paged = timed.filter((x) => x.book.pages)
  const totalDays = paged.reduce((s, x) => s + x.days, 0)
  const byDays = [...timed].sort((a, b) => a.days - b.days || collator.compare(a.book.title, b.book.title))

  const authors = new Map<string, { name: string; books: Book[] }>()
  for (const book of finished) {
    for (const name of new Set(book.authors)) {
      const key = name.trim().toLocaleLowerCase('es')
      if (!key) continue
      const entry = authors.get(key) ?? { name, books: [] }
      entry.books.push(book)
      authors.set(key, entry)
    }
  }

  const decades = new Map<number, Book[]>()
  for (const b of finished) {
    if (b.originalYear === undefined) continue
    const decade = Math.max(OLDEST_DECADE, Math.floor(b.originalYear / 10) * 10)
    decades.set(decade, [...(decades.get(decade) ?? []), b])
  }

  // Abandonados: las lecturas abandonadas en el periodo (en «Siempre», todas, también sin fecha).
  const { from, to } = periodRange(p, summary.from, today)
  const dropped = books.flatMap((book) =>
    (readings.get(book.id) ?? [])
      .filter((r) => r.result === 'abandoned' && (p.kind === 'all' || (!!r.end && r.end >= from && r.end <= to)))
      .map((reading) => ({ book, reading })),
  )

  return {
    books: finished,
    undated: summary.undated,
    genres: byMainGenre(finished),
    groups: by(GENRE_GROUP_KEYS, groupOf),
    lengths: by(LENGTHS, (b) => (b.pages ? lengthOf(b.pages) : undefined)),
    withoutPages: summary.withoutPages,
    pace: {
      readings: timed.length,
      daysPerBook: mean(timed.map((x) => x.days)),
      pagesPerDay: totalDays ? paged.reduce((s, x) => s + x.book.pages!, 0) / totalDays : null,
      fastest: byDays[0] ?? null,
      slowest: byDays.at(-1) ?? null,
    },
    ratings: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
      .map((rating) => ({ rating, books: finished.filter((b) => b.rating === rating) }))
      .filter((r) => r.books.length),
    unrated: finished.filter((b) => !b.rating).length,
    average: summary.average,
    authors: [...authors.values()]
      .sort((a, b) => b.books.length - a.books.length || collator.compare(a.name, b.name)),
    decades: [...decades].sort((a, b) => a[0] - b[0]).map(([decade, list]) => ({ decade, books: list })),
    withoutYear: finished.filter((b) => b.originalYear === undefined).length,
    abandoned: {
      books: [...new Map(dropped.map((d) => [d.book.id, d.book])).values()],
      progress: mean(dropped.flatMap((d) => (d.reading.progress.length ? [d.reading.progress.at(-1)!.fraction] : []))),
    },
  }
}

/** Los pendientes de hoy, con el que más lleva esperando primero. */
export function waiting(books: Book[]): Book[] {
  return books
    .filter((b) => b.status === 'toRead')
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt) || collator.compare(a.title, b.title))
}
