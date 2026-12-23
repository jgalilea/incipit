import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/db'
import { parseGoodreadsCsv, type GoodreadsRow } from './goodreads'
import { bookFor, importRows, planImport, readingsFor } from './importer'

const TODAY = '2026-12-23'
const csv = readFileSync(new URL('../../tests/e2e/fixtures/goodreads.csv', import.meta.url), 'utf8')

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const row = (o: Partial<GoodreadsRow> = {}): GoodreadsRow => ({
  goodreadsId: '1',
  rawTitle: 'Nada',
  title: 'Nada',
  authors: ['Carmen Laforet'],
  rating: 0,
  shelves: [],
  exclusiveShelf: 'read',
  status: 'read',
  readCount: 1,
  comicHints: [],
  ...o,
})

describe('lecturas de una fila', () => {
  it('leído una vez: una lectura terminada con la fecha de Goodreads', () => {
    const rs = readingsFor(row({ dateRead: '2025-06-01' }), 'b1')
    expect(rs).toHaveLength(1)
    expect(rs[0]).toMatchObject({ bookId: 'b1', start: null, end: '2025-06-01', result: 'finished', progress: [], deleted: 0 })
  })

  it('leído con «Read Count» 3: dos relecturas sin fecha y la última con fecha', () => {
    const rs = readingsFor(row({ readCount: 3, dateRead: '2026-01-14' }), 'b1')
    expect(rs.map((r) => [r.end, r.result])).toEqual([
      [null, 'finished'],
      [null, 'finished'],
      ['2026-01-14', 'finished'],
    ])
    expect(new Set(rs.map((r) => r.id)).size).toBe(3)
  })

  it('leído con «Read Count» 0 (Goodreads lo deja así a veces): una lectura igualmente', () => {
    expect(readingsFor(row({ readCount: 0 }), 'b1')).toHaveLength(1)
  })

  it('leído sin fecha: la lectura queda terminada sin fecha de fin', () => {
    expect(readingsFor(row(), 'b1')[0]).toMatchObject({ end: null, result: 'finished' })
  })

  it('abandonado: la última lectura queda abandonada', () => {
    const rs = readingsFor(row({ status: 'abandoned', readCount: 2, dateRead: '2024-01-01' }), 'b1')
    expect(rs.map((r) => [r.end, r.result])).toEqual([
      [null, 'finished'],
      ['2024-01-01', 'abandoned'],
    ])
  })

  it('leyendo: una lectura abierta, sin fecha (aunque Goodreads traiga una), tras las anteriores', () => {
    const rs = readingsFor(row({ status: 'reading', readCount: 2, dateRead: '2024-01-01' }), 'b1')
    expect(rs.map((r) => [r.end, r.result])).toEqual([
      [null, 'finished'],
      [null, 'ongoing'],
    ])
  })

  it('pendiente: tantas lecturas terminadas como diga «Read Count» (una relectura pendiente)', () => {
    expect(readingsFor(row({ status: 'toRead', readCount: 0 }), 'b1')).toEqual([])
    const rs = readingsFor(row({ status: 'toRead', readCount: 1, dateRead: '2024-01-01' }), 'b1')
    expect(rs.map((r) => [r.end, r.result])).toEqual([[null, 'finished']])
  })
})

describe('libro de una fila', () => {
  it('copia los datos del CSV y queda pendiente de emparejar', () => {
    const b = bookFor(
      row({
        goodreadsId: '101',
        rawTitle: 'La sombra del viento (El cementerio de los libros olvidados, #1)',
        title: 'La sombra del viento',
        series: 'El cementerio de los libros olvidados',
        seriesIndex: '1',
        authors: ['Carlos Ruiz Zafón'],
        isbn: '9780143034902',
        rating: 10,
        publisher: 'Penguin Books',
        binding: 'Paperback',
        pages: 487,
        year: 2005,
        originalYear: 2001,
        dateAdded: '2020-05-02',
        review: 'Me encantó.',
        privateNotes: 'Regalárselo',
      }),
      TODAY,
    )
    expect(b).toMatchObject({
      deleted: 0,
      editionPinned: false,
      language: 'es',
      title: 'La sombra del viento',
      series: 'El cementerio de los libros olvidados',
      seriesIndex: '1',
      authors: ['Carlos Ruiz Zafón'],
      isbn: '9780143034902',
      rating: 10,
      publisher: 'Penguin Books',
      pages: 487,
      year: 2005,
      originalYear: 2001,
      status: 'read',
      notes: '',
      imported: { review: 'Me encantó.', privateNotes: 'Regalárselo' },
      progressUnit: null,
      addedAt: '2020-05-02',
      source: 'goodreads',
      goodreadsIds: ['101'],
      goodreadsFormat: 'Paperback',
      match: {
        state: 'pending',
        attempts: 0,
        sourceTitle: 'La sombra del viento (El cementerio de los libros olvidados, #1)',
        sourceAuthor: 'Carlos Ruiz Zafón',
      },
    })
    expect(b.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(b.isComic).toBeUndefined()
  })

  it('sin fecha de alta, la de hoy; sin reseña ni notas, sin «imported»', () => {
    const b = bookFor(row(), TODAY)
    expect(b.addedAt).toBe(TODAY)
    expect(b.imported).toBeUndefined()
  })

  it('marca los cómics (dos indicios)', () => {
    expect(bookFor(row({ comicHints: ['editorial', 'título'] }), TODAY).isComic).toBe(true)
    expect(bookFor(row({ comicHints: ['título'] }), TODAY).isComic).toBeUndefined()
  })
})

describe('importación desde el CSV de Goodreads', () => {
  it('el plan separa los cómics y no cuenta nada como existente la primera vez', async () => {
    const rows = parseGoodreadsCsv(csv)
    const plan = await planImport(rows)
    expect(plan.existing).toBe(0)
    expect(plan.comics.map((r) => r.goodreadsId)).toEqual(['106'])
    expect(plan.books.map((r) => r.goodreadsId)).toEqual(['101', '102', '103', '104', '105', '107'])
  })

  it('crea los libros y sus lecturas en la base de datos', async () => {
    const rows = parseGoodreadsCsv(csv)
    const { books } = await planImport(rows)
    expect(await importRows(books, TODAY)).toBe(6)
    expect(await db.books.count()).toBe(6)
    const sombra = (await db.books.toArray()).find((b) => b.goodreadsIds?.includes('101'))!
    expect(sombra).toMatchObject({ title: 'La sombra del viento', series: 'El cementerio de los libros olvidados', seriesIndex: '1' })
    const lecturas = await db.readings.where('bookId').equals(sombra.id).toArray()
    // «Read Count» 2: una relectura sin fecha y la última con la de Goodreads.
    expect(lecturas.map((r) => r.end).sort()).toEqual(['2026-01-14', null].sort())
    const hailMary = (await db.books.toArray()).find((b) => b.goodreadsIds?.includes('103'))!
    expect(hailMary.status).toBe('reading')
    expect((await db.readings.where('bookId').equals(hailMary.id).toArray()).map((r) => r.result)).toEqual(['ongoing'])
    const paramo = (await db.books.toArray()).find((b) => b.goodreadsIds?.includes('104'))!
    expect(await db.readings.where('bookId').equals(paramo.id).count()).toBe(0)
  })

  it('reimportar no duplica: las filas ya importadas cuentan como existentes', async () => {
    const rows = parseGoodreadsCsv(csv)
    await importRows((await planImport(rows)).books, TODAY)
    const again = await planImport(rows)
    expect(again.existing).toBe(6)
    expect(again.books).toEqual([])
    // El cómic no se importó: sigue ofreciéndose.
    expect(again.comics.map((r) => r.goodreadsId)).toEqual(['106'])
  })

  it('los ids de un libro fundido también cuentan; los de un libro borrado no', async () => {
    const rows = parseGoodreadsCsv(csv)
    await importRows([], TODAY)
    const merged = { ...bookFor(rows[1]!, TODAY), goodreadsIds: ['102', '107'] }
    const gone = { ...bookFor(rows[0]!, TODAY), deleted: 1 as const }
    await db.books.bulkPut([merged, gone])
    const plan = await planImport(rows)
    expect(plan.existing).toBe(2)
    expect(plan.books.map((r) => r.goodreadsId)).toEqual(['101', '103', '104', '105'])
  })

  it('una importación vacía no crea nada', async () => {
    expect(await importRows([], TODAY)).toBe(0)
    expect(await db.books.count()).toBe(0)
  })
})
