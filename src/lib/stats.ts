/**
 * Estadísticas del resumen (decisiones.md, «Resumen anual»).
 *
 * - Cada lectura cuenta en el periodo en que **termina**.
 * - Páginas por mes: las páginas de cada lectura se reparten entre sus días
 *   (se cuentan el primero y el último). Si hay progreso anotado, se usa ese
 *   ritmo; si falta la fecha de inicio, todas van al día en que terminó. Las
 *   barras solo muestran los días que caen dentro del periodo.
 * - El mejor mes sale de esa línea.
 * - Favorito: el de nota más alta; si empatan, se devuelven todos y elige el usuario.
 */
import { addDays, daysBetween, MONTHS, today as todayOf, yearOf } from './dates'
import type { Book, IsoDate, Reading } from './model'

/* ------------------------------------------------------------ periodos */

export type Period =
  | { kind: 'year'; year: number }
  | { kind: 'month'; year: number; month: number }
  | { kind: 'summer'; year: number }
  | { kind: 'range'; from: IsoDate; to: IsoDate }
  | { kind: 'all' }

const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()

/**
 * Fechas de inicio y fin (incluidas) de un periodo. El verano va del 1 de
 * junio al 31 de agosto. «Desde siempre» empieza en la primera lectura.
 */
export function periodRange(p: Period, firstDate: IsoDate = '1900-01-01', today: IsoDate = todayOf()): { from: IsoDate; to: IsoDate } {
  switch (p.kind) {
    case 'year':
      return { from: `${p.year}-01-01`, to: `${p.year}-12-31` }
    case 'month':
      return { from: `${p.year}-${pad(p.month)}-01`, to: `${p.year}-${pad(p.month)}-${pad(lastDay(p.year, p.month))}` }
    case 'summer':
      return { from: `${p.year}-06-01`, to: `${p.year}-08-31` }
    case 'range':
      return p.from <= p.to ? { from: p.from, to: p.to } : { from: p.to, to: p.from }
    case 'all':
      return { from: firstDate, to: today }
  }
}

export function periodLabel(p: Period): string {
  switch (p.kind) {
    case 'year':
      return String(p.year)
    case 'month':
      return `${MONTHS[p.month - 1]} de ${p.year}`
    case 'summer':
      return `Verano de ${p.year}`
    case 'range':
      return `${p.from} — ${p.to}`
    case 'all':
      return 'Desde siempre'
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
  // Puntos del ritmo: inicio (0), anotaciones dentro de la lectura y fin (100 %).
  const marks = r.progress.filter((m) => m.date >= r.start! && m.date <= r.end!).sort((a, b) => a.date.localeCompare(b.date))
  const points: { date: IsoDate; fraction: number }[] = [{ date: r.start, fraction: 0 }, ...marks, { date: r.end, fraction: 1 }]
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
  /** Lecturas terminadas en el periodo, por orden de fin. */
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
}

export function summarize(books: Book[], readings: Map<string, Reading[]>, p: Period, today: IsoDate = todayOf()): Summary {
  const finishedEnds = books.flatMap((b) => (readings.get(b.id) ?? []).filter((r) => r.result === 'finished' && r.end).map((r) => r.end!))
  const first = finishedEnds.sort()[0] ?? today
  const { from, to } = periodRange(p, first, today)

  const entries: ReadEntry[] = []
  let rereads = 0
  for (const book of books) {
    const finished = (readings.get(book.id) ?? []).filter((r) => r.result === 'finished')
    for (const r of finished) {
      if (!r.end || r.end < from || r.end > to) continue
      entries.push({ book, reading: r })
      // Relectura: hay otra lectura terminada antes (con fecha anterior, o sin fecha).
      if (finished.some((o) => o !== r && (!o.end || o.end < r.end!))) rereads++
    }
  }
  entries.sort((a, b) => a.reading.end!.localeCompare(b.reading.end!))

  const distinct = [...new Map(entries.map((e) => [e.book.id, e.book])).values()]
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
  for (let y = yearOf(from), m = Number(from.slice(5, 7)); `${y}-${pad(m)}` <= to.slice(0, 7); m === 12 ? (y++, (m = 1)) : m++) {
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
  }
}
