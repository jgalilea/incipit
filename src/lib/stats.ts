/**
 * Estadísticas del resumen (decisiones.md, «Resumen anual»).
 *
 * - Cada lectura cuenta en el periodo en que **termina**. Las terminadas sin fecha (importadas)
 *   cuentan solo en «Siempre», y no salen en las páginas por mes.
 * - Páginas por mes: las páginas de cada lectura se reparten entre sus días
 *   (se cuentan el primero y el último). Si hay progreso anotado, se usa ese
 *   ritmo; si falta la fecha de inicio, todas van al día en que terminó. Las
 *   barras solo muestran los días que caen dentro del periodo.
 * - El mejor mes sale de esa línea.
 * - Favorito: el de nota más alta; si empatan, se devuelven todos y elige el usuario.
 */
import { addDays, daysBetween, today as todayOf, yearOf } from './dates'
import type { Book, IsoDate, Reading } from './model'

/* ------------------------------------------------------------ periodos */

export type Period =
  | { kind: 'year'; year: number }
  | { kind: 'month'; year: number; month: number }
  | { kind: 'season'; year: number; season: Season }
  | { kind: 'range'; from: IsoDate; to: IsoDate }
  | { kind: 'all' }

/** 0 primavera, 1 verano, 2 otoño, 3 invierno (el de diciembre de `year` a febrero del siguiente). */
export type Season = 0 | 1 | 2 | 3

export const SEASONS = ['Primavera', 'Verano', 'Otoño', 'Invierno'] as const

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/** La estación de una fecha, por meses completos (enero y febrero son del invierno del año anterior). */
export function seasonOf(date: IsoDate): { year: number; season: Season } {
  const y = yearOf(date)
  const m = Number(date.slice(5, 7))
  if (m <= 2) return { year: y - 1, season: 3 }
  if (m === 12) return { year: y, season: 3 }
  return { year: y, season: Math.floor((m - 3) / 3) as Season }
}

/** La estación anterior (-1) o la siguiente (1). */
export function stepSeason(p: { year: number; season: Season }, d: 1 | -1): { year: number; season: Season } {
  const i = p.year * 4 + p.season + d
  return { year: Math.floor(i / 4), season: (((i % 4) + 4) % 4) as Season }
}

/** «Verano 2026»; el invierno lleva los dos años: «Invierno 2025–26». */
export function seasonName(p: { year: number; season: Season }): string {
  return p.season === 3 ? `Invierno ${p.year}–${String(p.year + 1).slice(2)}` : `${SEASONS[p.season]} ${p.year}`
}

/**
 * Fechas de inicio y fin (incluidas) de un periodo. Las estaciones van por
 * meses completos: marzo–mayo, junio–agosto, septiembre–noviembre y
 * diciembre–febrero. «Desde siempre» empieza en la primera lectura.
 */
export function periodRange(p: Period, firstDate: IsoDate = '1900-01-01', today: IsoDate = todayOf()): { from: IsoDate; to: IsoDate } {
  switch (p.kind) {
    case 'year':
      return { from: `${p.year}-01-01`, to: `${p.year}-12-31` }
    case 'month':
      return { from: `${p.year}-${pad(p.month)}-01`, to: `${p.year}-${pad(p.month)}-${pad(lastDay(p.year, p.month))}` }
    case 'season': {
      if (p.season === 3) return { from: `${p.year}-12-01`, to: `${p.year + 1}-02-${pad(lastDay(p.year + 1, 2))}` }
      const m = 3 + p.season * 3
      return { from: `${p.year}-${pad(m)}-01`, to: `${p.year}-${pad(m + 2)}-${pad(lastDay(p.year, m + 2))}` }
    }
    case 'range':
      return p.from <= p.to ? { from: p.from, to: p.to } : { from: p.to, to: p.from }
    case 'all':
      return { from: firstDate, to: today }
  }
}

/* ----------------------------------------------------- páginas por día */

/**
 * Páginas de una lectura repartidas por día. Con progreso anotado, cada
 * tramo entre dos anotaciones reparte sus páginas entre sus días; sin fecha
 * de inicio, todo va al día del fin.
 */
export function pagesByDay(r: Reading, pages: number): Map<IsoDate, number> {
  const out = new Map<IsoDate, number>()
  if (!r.end || !pages) return out
  const add = (d: IsoDate, n: number) => out.set(d, (out.get(d) ?? 0) + n)
  if (!r.start || r.start > r.end) {
    add(r.end, pages)
    return out
  }
  // Tope de tramo: una lectura de más de 10 años (una fecha de inicio equivocada) se reparte solo en
  // sus últimos 10 años; si no, recorrería decenas de miles de días en cada cálculo del resumen.
  const MAX_DAYS = 3653
  const start = daysBetween(r.start, r.end) > MAX_DAYS ? addDays(r.end, -(MAX_DAYS - 1)) : r.start
  const end = r.end
  // Puntos del ritmo: inicio (0), anotaciones dentro de la lectura y fin (100 %).
  const marks = r.progress.filter((m) => m.date >= start && m.date <= end).sort((a, b) => a.date.localeCompare(b.date))
  const points: { date: IsoDate; fraction: number }[] = [{ date: start, fraction: 0 }, ...marks, { date: end, fraction: 1 }]
  let covered = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    // Nunca hacia atrás (si se corrigió el progreso a la baja, ese tramo no suma).
    const target = Math.max(covered, Math.min(1, b.fraction))
    const share = (target - covered) * pages
    covered = target
    if (share <= 0) continue
    // El primer tramo incluye el día de inicio; los demás empiezan el día siguiente al anterior.
    const first = i === 1 ? a.date : a.date === b.date ? b.date : addDays(a.date, 1)
    const days = Math.max(1, daysBetween(first, b.date))
    for (let k = 0; k < days; k++) add(addDays(first, k), share / days)
  }
  return out
}

/* ------------------------------------------------------------- resumen */

export interface ReadEntry {
  book: Book
  reading: Reading
}

export interface Summary {
  from: IsoDate
  to: IsoDate
  /** Lecturas terminadas en el periodo, por orden de fin; las de fecha desconocida, al final. */
  entries: ReadEntry[]
  /** Libros distintos leídos. */
  books: number
  pages: number
  /** Nota media de los libros puntuados (1-10), o null. */
  average: number | null
  /** Libros con la nota más alta (varios si empatan). */
  favorites: Book[]
  /** Lecturas que eran relecturas (el libro ya se había terminado antes). */
  rereads: number
  countries: string[]
  /** Páginas por mes dentro del periodo: [{ year, month (1-12), pages }]. */
  months: { year: number; month: number; pages: number }[]
  bestMonth: { year: number; month: number; pages: number } | null
  /** Libros sin número de páginas (no suman). */
  withoutPages: number
  /** ¿Hay alguna lectura con fecha? Sin ninguna, no hay meses ni fecha de inicio. */
  dated: boolean
  /** Libros contados de los que no se sabe cuándo se leyeron (solo en «Siempre»). */
  undated: number
}

export function summarize(books: Book[], readings: Map<string, Reading[]>, p: Period, today: IsoDate = todayOf()): Summary {
  const finishedEnds = books.flatMap((b) => (readings.get(b.id) ?? []).filter((r) => r.result === 'finished' && r.end).map((r) => r.end!))
  const first = finishedEnds.sort()[0] ?? today
  const { from, to } = periodRange(p, first, today)

  const entries: ReadEntry[] = []
  let rereads = 0
  for (const book of books) {
    const finished = (readings.get(book.id) ?? []).filter((r) => r.result === 'finished')
    for (const [i, r] of finished.entries()) {
      if (r.end ? r.end < from || r.end > to : p.kind !== 'all') continue
      entries.push({ book, reading: r })
      // Relectura: hay otra lectura terminada antes (con fecha anterior, o sin fecha). Entre dos sin
      // fecha, la primera de la lista es la primera lectura.
      if (finished.some((o, j) => o !== r && (r.end ? !o.end || o.end < r.end : !o.end && j < i))) rereads++
    }
  }
  entries.sort((a, b) => (a.reading.end ?? '9999').localeCompare(b.reading.end ?? '9999'))
  const dated = entries.some((e) => e.reading.end)

  const distinct = [...new Map(entries.map((e) => [e.book.id, e.book])).values()]
  const withDate = new Set(entries.filter((e) => e.reading.end).map((e) => e.book.id))
  const rated = distinct.filter((b) => b.rating > 0)
  const top = rated.length ? Math.max(...rated.map((b) => b.rating)) : 0

  // Páginas por mes, solo con los días que caen dentro del periodo.
  const perMonth = new Map<string, number>()
  for (const { book, reading } of entries) {
    for (const [day, n] of pagesByDay(reading, book.pages ?? 0)) {
      if (day < from || day > to) continue
      const k = day.slice(0, 7)
      perMonth.set(k, (perMonth.get(k) ?? 0) + n)
    }
  }
  const months: Summary['months'] = []
  // En «Siempre» sin ninguna fecha no hay meses que enseñar.
  const noMonths = p.kind === 'all' && !dated && entries.length > 0
  for (let y = yearOf(from), m = Number(from.slice(5, 7)); !noMonths && `${y}-${pad(m)}` <= to.slice(0, 7); m === 12 ? (y++, (m = 1)) : m++) {
    months.push({ year: y, month: m, pages: Math.round(perMonth.get(`${y}-${pad(m)}`) ?? 0) })
  }
  const bestMonth = months.reduce<Summary['bestMonth']>((best, m) => (m.pages > (best?.pages ?? 0) ? m : best), null)

  return {
    from,
    to,
    entries,
    books: distinct.length,
    pages: entries.reduce((s, e) => s + (e.book.pages ?? 0), 0),
    average: rated.length ? rated.reduce((s, b) => s + b.rating, 0) / rated.length : null,
    favorites: top ? rated.filter((b) => b.rating === top) : [],
    rereads,
    countries: [...new Set(distinct.flatMap((b) => b.countries ?? []))].sort((a, b) => a.localeCompare(b, 'es')),
    months,
    bestMonth,
    withoutPages: distinct.filter((b) => !b.pages).length,
    dated,
    undated: distinct.length - withDate.size,
  }
}
