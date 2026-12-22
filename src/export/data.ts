import { formatDateDots, MONTHS, today as todayOf } from '../lib/dates'
import type { Book } from '../lib/model'
import { periodLabel, type Period, type Summary } from '../lib/stats'
import type { ExportData } from './render'

const num = (n: number) => n.toLocaleString('es-ES')
const may = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Los datos de la imagen a partir del resumen. `favorite`: el elegido si hay empate. */
export function exportData(s: Summary, p: Period, favorite?: Book, today: string = todayOf()): ExportData {
  const fav = favorite ?? s.favorites[0]
  const heading = p.kind === 'year' ? 'Mi año en libros' : p.kind === 'all' ? 'Mis lecturas' : 'Mis lecturas'
  return {
    heading,
    period: p.kind === 'year' ? String(p.year) : periodLabel(p),
    books: s.books,
    favorite: fav ? { title: fav.title, author: fav.authors[0], coverId: fav.coverId, rating: fav.rating } : undefined,
    // Todas las portadas, una por libro, por orden de lectura.
    covers: [...new Map(s.entries.map((e) => [e.book.id, e.book])).values()].map((b) => ({ title: b.title, author: b.authors[0], coverId: b.coverId })),
    months: s.months.map((m) => ({ letter: MONTHS[m.month - 1]!.charAt(0).toUpperCase(), pages: m.pages })),
    bestMonth: s.bestMonth ? may(MONTHS[s.bestMonth.month - 1]!) : undefined,
    stats: [
      { label: 'Páginas', value: num(s.pages) },
      { label: 'Nota media', value: s.average === null ? '—' : s.average.toLocaleString('es-ES', { maximumFractionDigits: 1 }) },
      { label: 'Países', value: num(s.countries.length) },
      { label: 'Relecturas', value: num(s.rereads) },
    ],
    // Con el periodo en curso, hasta hoy.
    footer: `${formatDateDots(s.from).slice(0, 5)} — ${formatDateDots(s.to < today ? s.to : today).slice(0, 5)}.${(s.to < today ? s.to : today).slice(0, 4)}`,
  }
}
