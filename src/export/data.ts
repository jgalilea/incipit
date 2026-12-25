import { formatDateDots, MONTHS, today as todayOf } from '../lib/dates'
import { byMainGenre, genreName } from '../lib/genres'
import type { Book } from '../lib/model'
import { SEASONS, seasonName, type Period, type Summary } from '../lib/stats'
import type { ExportCover, ExportData } from './render'

const num = (n: number) => n.toLocaleString('es-ES')
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const HEADINGS: Record<Exclude<Period['kind'], 'season'>, string> = {
  year: 'Mi año en libros',
  month: 'Mi mes en libros',
  range: 'Mis lecturas',
  all: 'Mis lecturas',
}

const heading = (p: Period) => (p.kind === 'season' ? `Mi ${SEASONS[p.season].toLowerCase()} en libros` : HEADINGS[p.kind])
const genreHeading = (p: Period) => (p.kind === 'range' || p.kind === 'all' ? 'Mis géneros' : heading(p).replace('en libros', 'en géneros'))

/** El titular de la plantilla «Géneros»: el que más (o los dos que empatan arriba). */
export function genreTitle(genres: { name: string; count: number }[]): string {
  const top = genres.filter((g) => g.count === genres[0]?.count).map((g) => g.name.toLowerCase())
  return top.length > 2 ? 'Un poco de todo' : `Sobre todo, ${top.join(' y ')}`
}

/** Etiqueta corta del periodo para la imagen. */
export function exportPeriodLabel(p: Period, s: Summary): string {
  switch (p.kind) {
    case 'year':
      return String(p.year)
    case 'month':
      return `${may(MONTHS[p.month - 1]!)} ${p.year}`
    case 'season':
      return seasonName(p)
    case 'range':
      return `${formatDateDots(s.from)} — ${formatDateDots(s.to)}`
    case 'all':
      // Sin ninguna lectura con fecha no hay año de inicio que decir.
      return s.books && !s.dated ? 'Siempre' : `Desde ${s.from.slice(0, 4)}`
  }
}

/**
 * Barras y filas del calendario: por mes; si el periodo pasa de dos años,
 * por año (si no, serían barras demasiado finas).
 */
export function buckets(s: Summary): { label: string; letter: string; key: string; pages: number }[] {
  if (s.months.length <= 24) {
    return s.months.map((m) => ({
      key: `${m.year}-${String(m.month).padStart(2, '0')}`,
      label: MONTHS[m.month - 1]!.slice(0, 3),
      letter: MONTHS[m.month - 1]!.charAt(0).toUpperCase(),
      pages: m.pages,
    }))
  }
  const years = new Map<number, number>()
  for (const m of s.months) years.set(m.year, (years.get(m.year) ?? 0) + m.pages)
  return [...years].map(([y, pages]) => ({ key: String(y), label: String(y), letter: String(y).slice(2), pages }))
}

/** Los datos de la imagen a partir del resumen. `favorite`: el elegido si hay empate. */
export function exportData(s: Summary, p: Period, favorite?: Book, today: string = todayOf()): ExportData {
  const fav = favorite ?? s.favorites[0]
  const cover = (b: Book): ExportCover => ({ title: b.title, author: b.authors[0], coverId: b.coverId })
  const bs = buckets(s)
  const best = bs.reduce<(typeof bs)[number] | null>((b, x) => (x.pages > (b?.pages ?? 0) ? x : b), null)
  // Portadas de cada fila del calendario: lo terminado en ese mes (o año).
  const byKey = new Map<string, ExportCover[]>()
  for (const e of s.entries) {
    // Las de fecha desconocida no van en ningún mes.
    if (!e.reading.end) continue
    const key = bs[0]?.key.length === 4 ? e.reading.end.slice(0, 4) : e.reading.end.slice(0, 7)
    byKey.set(key, [...(byKey.get(key) ?? []), cover(e.book)])
  }
  const end = s.to < today ? s.to : today
  const genres = byMainGenre([...new Map(s.entries.map((e) => [e.book.id, e.book])).values()]).map((g) => ({
    name: genreName(g.id),
    count: g.books.length,
  }))
  return {
    genreHeading: genreHeading(p),
    genreTitle: genreTitle(genres),
    genres,
    heading: heading(p),
    period: exportPeriodLabel(p, s),
    books: s.books,
    favorite: fav ? { ...cover(fav), rating: fav.rating } : undefined,
    // Todas las portadas, una por libro, por orden de lectura.
    covers: [...new Map(s.entries.map((e) => [e.book.id, e.book])).values()].map(cover),
    months: bs.map((b) => ({ letter: b.letter, pages: b.pages })),
    bestMonth: best ? (best.key.length === 4 ? best.label : may(MONTHS[Number(best.key.slice(5)) - 1]!)) : undefined,
    rows: bs.map((b) => ({ label: b.label.toUpperCase(), pages: b.pages, best: b === best, covers: byKey.get(b.key) ?? [] })),
    stats: [
      { label: 'Páginas', value: num(s.pages) },
      { label: 'Nota media', value: s.average === null ? '—' : s.average.toLocaleString('es-ES', { maximumFractionDigits: 1 }) },
      { label: 'Países', value: num(s.countries.length) },
      { label: 'Relecturas', value: num(s.rereads) },
    ],
    // Con el periodo en curso, hasta hoy.
    footer: s.books && !s.dated ? '' : `${formatDateDots(s.from).slice(0, 5)} — ${formatDateDots(end).slice(0, 5)}.${end.slice(0, 4)}`,
  }
}
