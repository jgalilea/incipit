import { describe, expect, it } from 'vitest'
import type { Book, Reading } from '../lib/model'
import { summarize } from '../lib/stats'
import { noticeYear } from '../screens/library/YearNotice'
import { defaultYear } from '../screens/summary/Summary'
import { buckets, exportData, genreTitle } from './data'

const book = (id: string, pages: number, rating = 0): Book => ({
  id,
  updatedAt: 0,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title: id,
  authors: ['X'],
  pages,
  coverId: 1,
  status: 'read',
  rating,
  notes: '',
  progressUnit: null,
  addedAt: '2020-01-01',
  source: 'manual',
})
const r = (bookId: string, start: string, end: string): Reading => ({
  id: `${bookId}-${end}`,
  bookId,
  start,
  end,
  result: 'finished',
  progress: [],
  updatedAt: 0,
  deleted: 0,
})

describe('aviso y año por defecto', () => {
  it('el aviso sale del 1 de diciembre al 15 de enero', () => {
    expect(noticeYear('2026-12-01')).toBe(2026)
    expect(noticeYear('2027-01-15')).toBe(2026)
    expect(noticeYear('2027-01-16')).toBeNull()
    expect(noticeYear('2026-11-30')).toBeNull()
  })
  it('el resumen se abre con el año recién terminado hasta el 15 de enero', () => {
    expect(defaultYear('2027-01-10')).toBe(2026)
    expect(defaultYear('2027-02-01')).toBe(2027)
  })
})

describe('datos de la imagen', () => {
  const books = [book('a', 300, 9), book('b', 250, 8), book('c', 100, 7)]
  const readings = new Map([
    ['a', [r('a', '2015-01-01', '2015-01-10'), r('a', '2026-01-01', '2026-01-10')]],
    ['b', [r('b', '2026-03-01', '2026-03-05')]],
    ['c', [r('c', '2026-03-06', '2026-03-07')]],
  ])

  it('un año: filas por mes con sus portadas, el mejor mes y la cabecera', () => {
    const s = summarize(books, readings, { kind: 'year', year: 2026 }, '2026-12-21')
    const d = exportData(s, { kind: 'year', year: 2026 }, undefined, '2026-12-21')
    expect(d.heading).toBe('Mi año en libros')
    expect(d.period).toBe('2026')
    expect(d.rows).toHaveLength(12)
    expect(d.rows[2]).toMatchObject({ label: 'MAR', pages: 350, best: true })
    expect(d.rows[2]!.covers.map((c) => c.title)).toEqual(['b', 'c'])
    expect(d.footer).toBe('01.01 — 21.12.2026')
  })

  it('desde siempre: las barras van por año', () => {
    const s = summarize(books, readings, { kind: 'all' }, '2026-12-21')
    expect(buckets(s).map((b) => b.label)).toEqual([
      '2015',
      '2016',
      '2017',
      '2018',
      '2019',
      '2020',
      '2021',
      '2022',
      '2023',
      '2024',
      '2025',
      '2026',
    ])
    const d = exportData(s, { kind: 'all' }, undefined, '2026-12-21')
    expect(d.period).toBe('Desde 2015')
    expect(d.heading).toBe('Mis lecturas')
    expect(d.rows.find((x) => x.label === '2026')).toMatchObject({ pages: 650, best: true })
  })

  it('un mes y las estaciones', () => {
    const s = summarize(books, readings, { kind: 'month', year: 2026, month: 3 }, '2026-12-21')
    expect(exportData(s, { kind: 'month', year: 2026, month: 3 }).period).toBe('Marzo 2026')
    const v = summarize(books, readings, { kind: 'season', year: 2026, season: 1 }, '2026-12-21')
    expect(exportData(v, { kind: 'season', year: 2026, season: 1 }).heading).toBe('Mi verano en libros')
    const p = { kind: 'season', year: 2025, season: 3 } as const
    const i = exportData(summarize(books, readings, p, '2026-12-21'), p)
    expect([i.heading, i.period]).toEqual(['Mi invierno en libros', 'Invierno 2025–26'])
    // El invierno de 2025–26 incluye enero de 2026: «a» (enero de 2026) cuenta.
    expect(i.books).toBe(1)
  })
})

describe('plantilla «Géneros»', () => {
  it('el titular dice el que más, los dos que empatan o que hay de todo', () => {
    const g = (name: string, count: number) => ({ name, count })
    expect(genreTitle([g('Fantasía', 3), g('Terror', 1)])).toBe('Sobre todo, fantasía')
    expect(genreTitle([g('Fantasía', 2), g('Biografía y memorias', 2), g('Terror', 1)])).toBe('Sobre todo, fantasía y biografía y memorias')
    expect(genreTitle([g('A', 1), g('B', 1), g('C', 1)])).toBe('Un poco de todo')
  })

  it('cuenta los libros por su género principal, con la cabecera del periodo', () => {
    const books = [book('a', 300), book('b', 250), book('c', 100)]
    const tagged = books.map((b, i) => ({ ...b, genres: { ids: [i ? ('biography' as const) : ('fantasy' as const)], source: 'manual' as const } }))
    const readings = new Map(tagged.map((b) => [b.id, [r(b.id, '2026-03-01', '2026-03-05')]]))
    const p = { kind: 'year', year: 2026 } as const
    const d = exportData(summarize(tagged, readings, p, '2026-12-21'), p, undefined, '2026-12-21')
    expect(d.genreHeading).toBe('Mi año en géneros')
    expect(d.genres).toEqual([
      { name: 'Biografía y memorias', count: 2 },
      { name: 'Fantasía', count: 1 },
    ])
  })
})
