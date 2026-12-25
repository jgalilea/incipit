import { beforeEach, describe, expect, it } from 'vitest'
import { importBackup } from '../backup/backup'
import { sanitizeBook } from '../backup/sanitize'
import { applyMatch } from '../catalog/apply'
import type { MatchResult } from '../catalog/match'
import { db } from '../db/db'
import { mergeDuplicates } from '../db/duplicates'
import { restore, updateBook } from '../db/repo'
import { changedFields, manualOf, marks, noMarks, readMarks, withoutManual } from './manual'
import type { Book } from './model'

const book = (o: Partial<Book> = {}): Book => ({
  id: 'b1',
  updatedAt: 1,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title: 'Mi título',
  authors: ['Yo Misma'],
  pages: 111,
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'search',
  workId: 'OL1W',
  ...o,
})
const match: MatchResult = {
  found: true,
  workId: 'OL1W',
  work: { key: '/works/OL1W', title: 'Del catálogo', authors: [] },
  authors: ['Del Catálogo'],
  via: 'search',
  confidence: 'high',
  main: {
    edition: { key: '/books/OL2M', title: 'Del catálogo', isbn_13: ['9788408163435'], number_of_pages: 500, publishers: ['Planeta'] },
    score: 1,
    flags: [],
  },
  fellBackToOriginal: false,
  editions: [],
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('datos escritos a mano', () => {
  it('solo cuentan los que cambian de verdad', () => {
    const before = { title: 'Nada', authors: ['A', 'B'], isbn: '978-84-233-5700-0', pages: undefined }
    expect(changedFields(before, { title: ' Nada ', authors: ['A', 'B'], isbn: '9788423357000' })).toEqual([])
    expect(changedFields(before, { title: 'Nada.', authors: ['A'], pages: 3, isbn: before.isbn })).toEqual(['title', 'authors', 'pages'])
    expect(marks([])).toEqual({})
    expect(manualOf({ ...marks(['isbn', 'title']) })).toEqual(['title', 'isbn'])
    expect(noMarks(['pages'])).toEqual({ manualPages: undefined })
    expect(readMarks({ manualPages: true, manualTitle: 'sí', manualFields: ['year'] })).toEqual({ manualPages: true })
    expect(withoutManual({ manualPages: true }, { pages: 1, title: 'x' })).toEqual({ title: 'x' })
  })

  it('emparejar no los cambia; si el usuario elige la obra, sí, y se quita la marca', async () => {
    await db.books.put(book(marks(['title', 'authors', 'pages'])))
    await applyMatch('b1', match)
    expect(await db.books.get('b1')).toMatchObject({
      title: 'Mi título',
      authors: ['Yo Misma'],
      pages: 111,
      publisher: 'Planeta',
      editionId: 'OL2M',
      manualTitle: true,
      manualAuthors: true,
      manualPages: true,
    })
    await applyMatch('b1', match, { replaceManual: true })
    const after = (await db.books.get('b1'))!
    expect(after).toMatchObject({ title: 'Del catálogo', authors: ['Del Catálogo'], pages: 500 })
    expect(manualOf(after)).toEqual([])
  })

  it('al fundir libros repetidos se quedan los de cualquiera de los dos, con su marca', async () => {
    await db.books.bulkPut([
      book({ id: 'viejo', addedAt: '2020-01-01', title: 'Del catálogo', pages: 500, ...marks(['authors']) }),
      book({ id: 'nuevo', ...marks(['title', 'pages']) }),
    ])
    expect(await mergeDuplicates((await db.books.get('nuevo'))!)).toBe('viejo')
    expect(await db.books.get('viejo')).toMatchObject({ title: 'Mi título', pages: 111, manualTitle: true, manualAuthors: true, manualPages: true })
  })

  it('deshacer una edición quita también la marca; las copias y la sincronización la conservan', async () => {
    await db.books.put(book())
    const undo = await updateBook('b1', { pages: 222, manualPages: true })
    await restore(undo)
    const back = (await db.books.get('b1'))!
    expect(back.pages).toBe(111)
    expect(manualOf(back)).toEqual([])

    const raw = { ...book(), manualPages: true, manualTitle: 'x', manualInventado: true }
    for (const mode of [{}, { sync: true }]) {
      const clean = sanitizeBook(raw, '2026-12-25', mode)!
      expect(manualOf(clean)).toEqual(['pages'])
      expect(clean).not.toHaveProperty('manualInventado')
    }
    await db.books.clear()
    await importBackup(JSON.stringify({ format: 'incipit-backup', version: 2, books: [book(marks(['isbn']))], readings: [] }), '2026-12-25')
    expect(manualOf((await db.books.get('b1'))!)).toEqual(['isbn'])
  })
})
