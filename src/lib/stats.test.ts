import { describe, expect, it } from 'vitest'
import type { Book, Reading } from './model'
import { exportData } from '../export/data'
import { byMainGenre } from './genres'
import { pagesByDay, periodRange, seasonName, seasonOf, stepSeason, summarize } from './stats'

let n = 0
const book = (title: string, pages: number | undefined, rating = 0, extra: Partial<Book> = {}): Book => ({
  id: `b${++n}`,
  updatedAt: 0,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title,
  authors: ['X'],
  pages,
  status: 'read',
  rating,
  notes: '',
  progressUnit: null,
  addedAt: '2020-01-01',
  source: 'manual',
  ...extra,
})
const reading = (bookId: string, start: string | null, end: string | null, extra: Partial<Reading> = {}): Reading => ({
  id: `r${++n}`,
  bookId,
  start,
  end,
  result: 'finished',
  progress: [],
  updatedAt: 0,
  deleted: 0,
  ...extra,
})
const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)

describe('páginas por día', () => {
  it('reparte a partes iguales entre los días, contando el primero y el último', () => {
    const d = pagesByDay(reading('b', '2026-09-07', '2026-10-12'), 360)
    expect(d.size).toBe(36)
    expect(d.get('2026-09-07')).toBeCloseTo(10)
    expect(sum(d)).toBeCloseTo(360)
  })

  it('sin fecha de inicio, todo al día del fin', () => {
    expect([...pagesByDay(reading('b', null, '2026-03-01'), 200)]).toEqual([['2026-03-01', 200]])
  })

  it('con progreso anotado, sigue el ritmo real', () => {
    // 1-10 de marzo: hasta el 5 solo el 10 %; del 6 al 10, el 90 % restante.
    const d = pagesByDay(reading('b', '2026-03-01', '2026-03-10', { progress: [{ date: '2026-03-05', fraction: 0.1 }] }), 100)
    expect(d.get('2026-03-01')).toBeCloseTo(2) // 10 páginas entre 5 días
    expect(d.get('2026-03-06')).toBeCloseTo(18) // 90 entre 5 días
    expect(sum(d)).toBeCloseTo(100)
  })

  it('un progreso corregido a la baja no resta', () => {
    const d = pagesByDay(
      reading('b', '2026-03-01', '2026-03-03', {
        progress: [
          { date: '2026-03-01', fraction: 0.6 },
          { date: '2026-03-02', fraction: 0.4 },
        ],
      }),
      100,
    )
    expect(sum(d)).toBeCloseTo(100)
    expect([...d.values()].every((v) => v >= 0)).toBe(true)
  })
})

describe('periodos', () => {
  it('año, mes (con bisiestos), verano, rango y desde siempre', () => {
    expect(periodRange({ kind: 'year', year: 2026 })).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(periodRange({ kind: 'month', year: 2028, month: 2 })).toEqual({ from: '2028-02-01', to: '2028-02-29' })
    expect(periodRange({ kind: 'season', year: 2026, season: 0 })).toEqual({ from: '2026-03-01', to: '2026-05-31' })
    expect(periodRange({ kind: 'season', year: 2026, season: 1 })).toEqual({ from: '2026-06-01', to: '2026-08-31' })
    expect(periodRange({ kind: 'season', year: 2026, season: 2 })).toEqual({ from: '2026-09-01', to: '2026-11-30' })
    // El invierno cruza el año (y febrero bisiesto).
    expect(periodRange({ kind: 'season', year: 2027, season: 3 })).toEqual({ from: '2027-12-01', to: '2028-02-29' })
    expect(periodRange({ kind: 'range', from: '2026-05-10', to: '2026-01-01' })).toEqual({ from: '2026-01-01', to: '2026-05-10' })
    expect(periodRange({ kind: 'all' }, '2015-04-09', '2026-12-21')).toEqual({ from: '2015-04-09', to: '2026-12-21' })
  })
})

describe('resumen', () => {
  const sombra = book('La sombra del viento', 576, 9, { countries: ['España'] })
  const paramo = book('Pedro Páramo', 130, 10, { countries: ['México'] })
  const ficciones = book('Ficciones', 196, 10, { countries: ['Argentina'] })
  const casa = book('La casa de los espíritus', 453, 8, { countries: ['Chile'] })
  const sinPaginas = book('Sin páginas', undefined, 0, { countries: ['España'] })
  const pendiente = book('Pendiente', 300, 0, { status: 'toRead' })
  const books = [sombra, paramo, ficciones, casa, sinPaginas, pendiente]
  const readings = new Map<string, Reading[]>([
    // Relectura: leído en 2015 y en enero de 2026.
    [sombra.id, [reading(sombra.id, '2015-03-12', '2015-04-09'), reading(sombra.id, '2026-01-02', '2026-01-14')]],
    [paramo.id, [reading(paramo.id, '2026-01-16', '2026-01-17')]],
    // Relectura de una lectura importada sin fechas.
    [ficciones.id, [reading(ficciones.id, null, null), reading(ficciones.id, '2026-07-03', '2026-07-25')]],
    // Empezado en septiembre, terminado en octubre.
    [casa.id, [reading(casa.id, '2026-09-07', '2026-10-12')]],
    [sinPaginas.id, [reading(sinPaginas.id, null, '2026-12-06')]],
    // Empezado en diciembre de 2025: cuenta en 2026, pero sus páginas de 2025 no salen en las barras.
    [pendiente.id, [reading(pendiente.id, '2025-12-17', '2026-01-15', { result: 'abandoned' })]],
  ])
  const s = summarize(books, readings, { kind: 'year', year: 2026 }, '2026-12-21')

  it('cuenta las lecturas terminadas en el año', () => {
    expect(s.entries.map((e) => e.book.title)).toEqual([
      'La sombra del viento',
      'Pedro Páramo',
      'Ficciones',
      'La casa de los espíritus',
      'Sin páginas',
    ])
    expect(s.books).toBe(5)
    expect(s.pages).toBe(576 + 130 + 196 + 453)
    expect(s.withoutPages).toBe(1)
  })

  it('nota media, favoritos empatados, relecturas y países', () => {
    expect(s.average).toBeCloseTo((9 + 10 + 10 + 8) / 4)
    expect(s.favorites.map((b) => b.title)).toEqual(['Pedro Páramo', 'Ficciones'])
    expect(s.rereads).toBe(2)
    expect(s.countries).toEqual(['Argentina', 'Chile', 'España', 'México'])
  })

  it('páginas por mes y mejor mes', () => {
    expect(s.months).toHaveLength(12)
    const m = (k: number) => s.months[k - 1]!.pages
    expect(m(1)).toBe(576 + 130)
    expect(m(7)).toBe(196)
    // 453 páginas en 36 días: 24 en septiembre y 12 en octubre.
    expect(m(9)).toBe(Math.round((453 / 36) * 24))
    expect(m(10)).toBe(Math.round((453 / 36) * 12))
    expect(s.bestMonth).toMatchObject({ month: 1, pages: 706 })
  })

  it('el verano y los meses del periodo', () => {
    const v = summarize(books, readings, { kind: 'season', year: 2026, season: 1 }, '2026-12-21')
    expect(v.entries.map((e) => e.book.title)).toEqual(['Ficciones'])
    expect(v.months.map((x) => x.month)).toEqual([6, 7, 8])
  })

  it('desde siempre incluye la primera lectura', () => {
    const all = summarize(books, readings, { kind: 'all' }, '2026-12-21')
    expect(all.from).toBe('2015-04-09')
    expect(all.books).toBe(5)
    // Seis con fecha y la importada sin ella (en «Siempre» cuentan todas).
    expect(all.entries).toHaveLength(7)
  })
})

describe('estaciones', () => {
  it('la estación de una fecha, sus nombres y el paso a la anterior o la siguiente', () => {
    expect(seasonOf('2026-03-01')).toEqual({ year: 2026, season: 0 })
    expect(seasonOf('2026-08-31')).toEqual({ year: 2026, season: 1 })
    expect(seasonOf('2026-11-30')).toEqual({ year: 2026, season: 2 })
    expect(seasonOf('2026-12-22')).toEqual({ year: 2026, season: 3 })
    expect(seasonOf('2027-02-10')).toEqual({ year: 2026, season: 3 })
    expect(seasonName({ year: 2025, season: 3 })).toBe('Invierno 2025–26')
    expect(seasonName({ year: 2026, season: 2 })).toBe('Otoño 2026')
    expect(stepSeason({ year: 2026, season: 0 }, -1)).toEqual({ year: 2025, season: 3 })
    expect(stepSeason({ year: 2025, season: 3 }, 1)).toEqual({ year: 2026, season: 0 })
    expect(stepSeason({ year: 2026, season: 2 }, 1)).toEqual({ year: 2026, season: 3 })
  })
})

describe('fechas absurdas', () => {
  it('una lectura empezada hace siglos no recorre siglos de días', () => {
    const t0 = performance.now()
    const m = pagesByDay(
      { id: 'r', bookId: 'b', start: '1000-01-01', end: '2026-01-10', result: 'finished', progress: [], updatedAt: 0, deleted: 0 },
      300,
    )
    expect(performance.now() - t0).toBeLessThan(500)
    expect([...m.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(300)
    expect([...m.keys()].sort()[0]! >= '2016-01-01').toBe(true)
  })
})

describe('leídos sin fecha (criterio 13)', () => {
  const old = book('Sin fecha', 200, 10, { countries: ['Chile'], genres: { ids: ['fantasy'], source: 'auto' } })
  const dated = book('Con fecha', 100, 6, { genres: { ids: ['scifi', 'fantasy'], source: 'manual' } })
  const both = book('Releído', 50, 0)
  const list = [old, dated, both]
  const map = new Map([
    [old.id, [reading(old.id, null, null)]],
    [dated.id, [reading(dated.id, '2026-03-01', '2026-03-10')]],
    [both.id, [reading(both.id, null, null), reading(both.id, null, null), reading(both.id, null, '2025-01-05')]],
  ])

  it('en «Siempre» cuentan en todo menos en los meses, y se dice cuántos son', () => {
    const s = summarize(list, map, { kind: 'all' }, '2026-12-21')
    expect(s.books).toBe(3)
    expect(s.pages).toBe(200 + 100 + 50 * 3)
    expect(s.average).toBe(8)
    expect(s.favorites.map((b) => b.title)).toEqual(['Sin fecha'])
    expect(s.countries).toEqual(['Chile'])
    expect(s.undated).toBe(1)
    expect(s.dated).toBe(true)
    // La primera fecha conocida marca el inicio, y por los meses solo van las páginas con fecha.
    expect(s.from).toBe('2025-01-05')
    expect(s.months.reduce((a, m) => a + m.pages, 0)).toBe(150)
    // Tres lecturas del releído: dos relecturas (la primera sin fecha es la primera lectura).
    expect(s.rereads).toBe(2)
    // Las de fecha desconocida, al final.
    expect(s.entries.at(-1)!.reading.end).toBeNull()
    // Por el género principal; el que no tiene no sale.
    expect(byMainGenre([...new Set(s.entries.map((e) => e.book))]).map((g) => [g.id, g.books.length])).toEqual([
      ['fantasy', 1],
      ['scifi', 1],
    ])
  })

  it('en los demás periodos no cuentan', () => {
    for (const p of [
      { kind: 'year', year: 2026 },
      { kind: 'range', from: '1900-01-01', to: '2026-12-21' },
    ] as const) {
      const s = summarize(list, map, p, '2026-12-21')
      expect(s.entries.every((e) => e.reading.end)).toBe(true)
      expect(s.undated).toBe(0)
      expect(s.entries.map((e) => e.book.title)).not.toContain('Sin fecha')
    }
  })

  it('con todas las lecturas sin fecha: sin meses ni fecha de inicio, y sin romper la imagen', () => {
    const s = summarize([old], map, { kind: 'all' }, '2026-12-21')
    expect(s.books).toBe(1)
    expect(s.dated).toBe(false)
    expect(s.months).toEqual([])
    expect(s.bestMonth).toBeNull()
    const d = exportData(s, { kind: 'all' }, undefined, '2026-12-21')
    expect(d).toMatchObject({ period: 'Siempre', footer: '', rows: [], months: [], books: 1 })
    expect(d.covers).toHaveLength(1)
  })

  it('sin ninguna lectura, «Siempre» queda como antes', () => {
    const s = summarize([], new Map(), { kind: 'all' }, '2026-12-21')
    expect(s).toMatchObject({ books: 0, from: '2026-12-21', undated: 0 })
  })
})
