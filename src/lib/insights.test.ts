import { describe, expect, it } from 'vitest'
import { insights, previousPeriod, waiting } from './insights'
import type { Book, Reading } from './model'

let n = 0
const book = (title: string, extra: Partial<Book> = {}): Book => ({
  id: `b${++n}`,
  updatedAt: 0,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title,
  authors: ['Autora'],
  status: 'read',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2020-01-01',
  source: 'manual',
  ...extra,
})
const reading = (b: Book, start: string | null, end: string | null, extra: Partial<Reading> = {}): Reading => ({
  id: `r${++n}`,
  bookId: b.id,
  start,
  end,
  result: 'finished',
  progress: [],
  updatedAt: 0,
  deleted: 0,
  ...extra,
})
const map = (...rs: Reading[]) => {
  const m = new Map<string, Reading[]>()
  for (const r of rs) m.set(r.bookId, [...(m.get(r.bookId) ?? []), r])
  return m
}
const titles = (bs: Book[]) => bs.map((b) => b.title)
const Y = { kind: 'year', year: 2026 } as const
const TODAY = '2026-12-21'

describe('estadísticas', () => {
  it('sin nada, todo vacío y sin números raros', () => {
    const s = insights([], new Map(), Y, TODAY)
    expect(s.books).toEqual([])
    expect(s.pace).toEqual({ readings: 0, daysPerBook: null, pagesPerDay: null, fastest: null, slowest: null })
    expect(s).toMatchObject({ genres: [], ratings: [], authors: [], decades: [], average: null, abandoned: { books: [], progress: null } })
  })

  it('ficción, no ficción, juvenil o infantil como principal (ninguna) y sin género, por el principal', () => {
    const books = [
      book('F', { genres: { ids: ['fantasy', 'essay'], source: 'manual' } }),
      book('N', { genres: { ids: ['history', 'historical'], source: 'auto' } }),
      book('J', { genres: { ids: ['youngAdult'], source: 'auto' } }),
      book('I', { genres: { ids: ['children', 'fantasy'], source: 'manual' } }),
      book('S', { genres: { ids: [], source: 'auto' } }),
    ]
    const s = insights(books, map(...books.map((b) => reading(b, null, '2026-02-01'))), Y, TODAY)
    expect(titles(s.groups.fiction)).toEqual(['F'])
    expect(titles(s.groups.nonfiction)).toEqual(['N'])
    expect(titles(s.groups.audience)).toEqual(['J', 'I'])
    expect(titles(s.groups.none)).toEqual(['S'])
  })

  it('longitud en sus tres tramos, y cuántos no tienen páginas', () => {
    const books = [299, 300, 499, 500, undefined].map((pages) => book(String(pages), { pages }))
    const s = insights(books, map(...books.map((b) => reading(b, null, '2026-02-01'))), Y, TODAY)
    expect(titles(s.lengths.short)).toEqual(['299'])
    expect(titles(s.lengths.medium)).toEqual(['300', '499'])
    expect(titles(s.lengths.long)).toEqual(['500'])
    expect(s.withoutPages).toBe(1)
  })

  it('el ritmo cuenta lecturas con inicio y fin, ambos días incluidos; las fechas al revés no', () => {
    const a = book('Un día', { pages: 100 })
    const b = book('Diez días', { pages: 200 })
    const c = book('Al revés', { pages: 1000 })
    const d = book('Sin inicio', { pages: 1000 })
    const s = insights(
      [a, b, c, d],
      map(
        reading(a, '2026-03-01', '2026-03-01'),
        reading(b, '2026-03-01', '2026-03-10'),
        reading(b, '2026-05-01', '2026-05-10'),
        reading(c, '2026-04-09', '2026-04-01'),
        reading(d, null, '2026-04-01'),
      ),
      Y,
      TODAY,
    )
    // Tres lecturas (dos del mismo libro): 1, 10 y 10 días; 500 páginas en 21 días.
    expect(s.pace.readings).toBe(3)
    expect(s.pace.daysPerBook).toBe(7)
    expect(s.pace.pagesPerDay).toBeCloseTo(500 / 21)
    expect(s.pace.fastest).toMatchObject({ days: 1, book: { title: 'Un día' } })
    expect(s.pace.slowest).toMatchObject({ days: 10, book: { title: 'Diez días' } })
    expect(s.books).toHaveLength(4)
  })

  it('sin páginas, hay días por libro pero no páginas al día', () => {
    const a = book('A')
    const s = insights([a], map(reading(a, '2026-03-01', '2026-03-04')), Y, TODAY)
    expect(s.pace).toMatchObject({ daysPerBook: 4, pagesPerDay: null })
  })

  it('notas de mayor a menor; autores con empate por nombre; una relectura cuenta un libro', () => {
    const books = [
      book('1', { rating: 7, authors: ['Zeta'] }),
      book('2', { rating: 9, authors: ['Álvarez', 'Zeta'] }),
      book('3', { rating: 9, authors: ['Álvarez'] }),
      book('4', { authors: ['B', 'C', 'D', 'E'] }),
    ]
    const s = insights(books, map(...books.map((b) => reading(b, null, '2026-02-01')), reading(books[0]!, null, '2026-06-01')), Y, TODAY)
    expect(s.ratings.map((r) => [r.rating, r.books.length])).toEqual([
      [9, 2],
      [7, 1],
    ])
    expect(s.unrated).toBe(1)
    expect(s.average).toBeCloseTo(25 / 3)
    expect(s.authors.map((a) => [a.name, a.books.length])).toEqual([
      ['Álvarez', 2],
      ['Zeta', 2],
      ['B', 1],
      ['C', 1],
      ['D', 1],
      ['E', 1],
    ])
  })

  it('décadas por la primera publicación, no por el año de la edición', () => {
    const books = [
      book('antiguo', { originalYear: -700 }),
      book('1949', { originalYear: 1949 }),
      book('1950', { originalYear: 1950 }),
      book('2001', { originalYear: 2001, year: 2020 }),
      book('solo edición', { year: 2020 }),
    ]
    const s = insights(books, map(...books.map((b) => reading(b, null, '2026-02-01'))), Y, TODAY)
    expect(s.decades.map((d) => [d.decade, titles(d.books)])).toEqual([
      [1940, ['antiguo', '1949']],
      [1950, ['1950']],
      [2000, ['2001']],
    ])
    expect(s.withoutYear).toBe(1)
  })

  it('abandonados en el periodo, con su progreso medio; en «Siempre», también sin fecha', () => {
    const a = book('A', { status: 'abandoned' })
    const b = book('B', { status: 'abandoned' })
    const c = book('C', { status: 'abandoned' })
    const rs = map(
      reading(a, null, '2026-02-01', { result: 'abandoned', progress: [{ date: '2026-01-01', fraction: 0.2 }] }),
      reading(b, null, '2025-02-01', { result: 'abandoned', progress: [{ date: '2025-01-01', fraction: 0.6 }] }),
      reading(c, null, null, { result: 'abandoned' }),
    )
    expect(insights([a, b, c], rs, Y, TODAY).abandoned).toMatchObject({ progress: 0.2 })
    expect(titles(insights([a, b, c], rs, Y, TODAY).abandoned.books)).toEqual(['A'])
    const all = insights([a, b, c], rs, { kind: 'all' }, TODAY)
    expect(titles(all.abandoned.books)).toEqual(['A', 'B', 'C'])
    expect(all.abandoned.progress).toBeCloseTo(0.4)
  })

  it('en «Siempre» entran los leídos sin fecha, salvo en el ritmo, y se dice cuántos', () => {
    const a = book('A', { pages: 100, rating: 8, originalYear: 1990 })
    const rs = map(reading(a, '2020-01-01', null))
    const all = insights([a], rs, { kind: 'all' }, TODAY)
    expect(all).toMatchObject({ undated: 1, average: 8 })
    expect(all.books).toHaveLength(1)
    expect(all.pace.readings).toBe(0)
    expect(insights([a], rs, Y, TODAY).books).toHaveLength(0)
  })

  it('el periodo anterior: año, mes (también enero) y estación; «Fechas» y «Siempre» no se comparan', () => {
    expect(previousPeriod(Y)).toEqual({ kind: 'year', year: 2025 })
    expect(previousPeriod({ kind: 'month', year: 2026, month: 1 })).toEqual({ kind: 'month', year: 2025, month: 12 })
    expect(previousPeriod({ kind: 'month', year: 2026, month: 5 })).toEqual({ kind: 'month', year: 2026, month: 4 })
    expect(previousPeriod({ kind: 'season', year: 2026, season: 0 })).toEqual({ kind: 'season', year: 2025, season: 3 })
    expect(previousPeriod({ kind: 'range', from: '2026-01-01', to: '2026-02-01' })).toBeNull()
    expect(previousPeriod({ kind: 'all' })).toBeNull()
  })

  it('pendientes: los de hoy, el que más espera primero', () => {
    const books = [
      book('nuevo', { status: 'toRead', addedAt: '2026-01-01' }),
      book('leído'),
      book('viejo', { status: 'toRead', addedAt: '2022-01-01' }),
    ]
    expect(titles(waiting(books))).toEqual(['viejo', 'nuevo'])
  })
})
