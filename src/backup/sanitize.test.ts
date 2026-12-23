import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/db'
import { DEFAULT_SETTINGS } from '../lib/model'
import { importBackup } from './backup'
import { sanitizeBook, sanitizeReading, sanitizeSettings } from './sanitize'

const TODAY = '2026-12-23'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('limpieza de copias', () => {
  it('un libro con tipos raros queda usable o se descarta', () => {
    expect(sanitizeBook({ title: 'Sin id' }, TODAY)).toBeNull()
    expect(sanitizeBook({ id: 'x' }, TODAY)).toBeNull()
    expect(sanitizeBook('no soy un libro', TODAY)).toBeNull()
    const b = sanitizeBook(
      {
        id: 'b1',
        title: '  Dune  ',
        authors: 'Frank Herbert', // no es una lista
        status: 'quemado', // estado inventado
        rating: 999,
        workId: 'OL1W" } UNION { ?x ?y ?z', // inyección en SPARQL
        editionId: '../../evil',
        coverId: -5,
        isbn: '978-84-666-1234-5',
        pages: 1e9,
        addedAt: '0001-01-01',
        deleted: 'sí',
        updatedAt: 'ayer',
      },
      TODAY,
    )!
    expect(b).toMatchObject({
      id: 'b1',
      title: 'Dune',
      authors: [],
      status: 'toRead',
      rating: 10,
      deleted: 0,
      updatedAt: 0,
      addedAt: TODAY,
    })
    expect(b.workId).toBeUndefined()
    expect(b.editionId).toBeUndefined()
    expect(b.coverId).toBeUndefined()
    expect(b.pages).toBeUndefined()
    expect(b.isbn).toBe('9788466612345')
  })

  it('una lectura con fechas imposibles o al revés', () => {
    expect(sanitizeReading({ id: 'r', bookId: 'b', result: 'inventado' })).toBeNull()
    expect(sanitizeReading({ id: 'r', bookId: 'b', result: 'finished', start: '0001-01-01', end: '2026-01-10' })).toMatchObject({
      start: null,
      end: '2026-01-10',
    })
    expect(sanitizeReading({ id: 'r', bookId: 'b', result: 'finished', start: '2026-02-01', end: '2026-01-01' })).toMatchObject({
      start: '2026-01-01',
      end: '2026-02-01',
    })
    expect(sanitizeReading({ id: 'r', bookId: 'b', result: 'ongoing', start: '2026-02-01', end: '2026-03-01' })!.end).toBeNull()
    expect(
      sanitizeReading({
        id: 'r',
        bookId: 'b',
        result: 'finished',
        progress: [
          { date: '2026-01-02', fraction: 7 },
          { date: 'x', fraction: 0.5 },
        ],
      })!.progress,
    ).toEqual([{ date: '2026-01-02', fraction: 1 }])
  })

  it('ajustes: lo que no vale, el valor de siempre', () => {
    expect(sanitizeSettings({ accent: 'chartreuse', theme: 'dark', updatedAt: 5 }, DEFAULT_SETTINGS)).toMatchObject({
      accent: 'blue',
      theme: 'dark',
      updatedAt: 5,
    })
  })

  it('importar una copia con registros dañados: entra lo bueno y se cuenta lo descartado', async () => {
    const copy = {
      format: 'incipit-backup',
      version: 2,
      books: [{ id: 'a', title: 'Bueno', authors: ['X'], status: 'read', updatedAt: 1, deleted: 0 }, { title: 'sin id' }, null, 42],
      readings: [{ id: 'r', bookId: 'a', result: 'finished', end: '2026-01-01', updatedAt: 1 }, { id: 'malo' }],
    }
    const r = await importBackup(JSON.stringify(copy), TODAY)
    expect(r).toMatchObject({ added: 1, invalid: 4 })
    expect((await db.books.toArray()).map((b) => b.title)).toEqual(['Bueno'])
    expect(await db.readings.count()).toBe(1)
  })

  it('una copia v1 con tipos raros no rompe nada', async () => {
    const r = await importBackup(
      JSON.stringify([{ title: 'Uno', authors: 'no es lista', status: 'leido', thumbnail: 5 }, { title: 7 }]),
      TODAY,
    )
    expect(r.added).toBe(1)
    const b = (await db.books.toArray())[0]!
    expect(b.authors).toEqual([])
    expect(b.status).toBe('read')
  })
})

describe('CSV exportado', () => {
  it('protege las celdas que una hoja de cálculo ejecutaría como fórmulas', async () => {
    const { csvCell } = await import('./backup')
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`)
    expect(csvCell('+34 600')).toBe("'+34 600")
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('Dune')).toBe('Dune')
    expect(csvCell(-3)).toBe('-3')
  })
})
