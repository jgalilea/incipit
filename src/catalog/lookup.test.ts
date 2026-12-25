import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import type { Book } from '../lib/model'
import { bneByIsbn } from './bne'
import { lookupIsbn } from './lookup'
import { CatalogError, getEditionByIsbn } from './openLibrary'
import { hitsByIds } from './search'

vi.mock('./bne', () => ({ bneByIsbn: vi.fn() }))
vi.mock('./search', () => ({ hitsByIds: vi.fn() }))
vi.mock('./openLibrary', async (original) => ({
  ...(await original<typeof import('./openLibrary')>()),
  getEditionByIsbn: vi.fn(),
  getWork: vi.fn(),
  getAuthor: vi.fn(),
}))

const byIsbn = vi.mocked(getEditionByIsbn)
const bne = vi.mocked(bneByIsbn)
const hits = vi.mocked(hitsByIds)

const book = (o: Partial<Book>): Book => ({
  id: 'b1',
  updatedAt: 1,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title: 'Dune',
  authors: [],
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'manual',
  ...o,
})
const ISBN = '9788466353779'

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.clearAllMocks()
  byIsbn.mockResolvedValue(null)
  bne.mockResolvedValue(null)
  hits.mockResolvedValue([{ workId: 'OL2W', title: 'Dune', authors: ['Frank Herbert'], editions: 3 }])
})
afterEach(() => vi.restoreAllMocks())

describe('qué hacer con un ISBN', () => {
  it('en la biblioteca (también escrito en 10 cifras y con guiones): a su ficha, sin preguntar a nadie', async () => {
    await db.books.put(book({ isbn: '84-663-5377-1' }))
    expect(await lookupIsbn(ISBN)).toEqual({ kind: 'library', bookId: 'b1' })
    expect(byIsbn).not.toHaveBeenCalled()
  })

  it('la obra ya está (con otra edición): a su ficha; un libro borrado no cuenta', async () => {
    byIsbn.mockResolvedValue({ key: '/books/OL21M', title: 'Dune', works: [{ key: '/works/OL2W' }] })
    await db.books.put(book({ workId: 'OL2W', isbn: '9780441172719' }))
    expect(await lookupIsbn(ISBN)).toEqual({ kind: 'library', bookId: 'b1' })
    await db.books.put(book({ workId: 'OL2W', isbn: ISBN, deleted: 1 }))
    expect((await lookupIsbn(ISBN)).kind).toBe('preview')
  })

  it('en Open Library: la ficha previa con la edición escaneada, aunque esté en otro idioma', async () => {
    byIsbn.mockResolvedValue({
      key: '/books/OL23M',
      title: 'Dune',
      languages: [{ key: '/languages/eng' }],
      isbn_13: ['9780000000002'],
      works: [{ key: '/works/OL2W' }],
    })
    const res = await lookupIsbn('9780441172719')
    expect(res).toMatchObject({ kind: 'preview', hit: { workId: 'OL2W' }, edition: { language: 'eng' } })
    expect(res.kind === 'preview' && res.edition.edition.isbn_13![0]).toBe('9780441172719')
  })

  it('si no está por 13 cifras se prueba con 10; sin obra, se sigue como si no estuviera', async () => {
    byIsbn.mockResolvedValueOnce(null).mockResolvedValueOnce({ key: '/books/OL1M', title: 'Suelta' })
    expect((await lookupIsbn(ISBN)).kind).toBe('manual')
    expect(byIsbn.mock.calls.map((c) => c[0])).toEqual([ISBN, '8466353771'])
  })

  it('solo en la BNE: sus datos; la BNE, solo con ISBN de España', async () => {
    bne.mockResolvedValue({ title: 'La casa vacía', author: 'Inés Vidal', pages: 312 })
    expect(await lookupIsbn('9788400000011')).toEqual({
      kind: 'bne',
      fields: { title: 'La casa vacía', authors: ['Inés Vidal'], pages: 312, publisher: undefined, year: undefined },
    })
    expect((await lookupIsbn('9791380000018')).kind).toBe('bne')
    bne.mockClear()
    expect((await lookupIsbn('9780441172719')).kind).toBe('manual')
    expect(bne).not.toHaveBeenCalled()
  })

  it('un fallo de Open Library o de la BNE no es «no está»', async () => {
    byIsbn.mockRejectedValueOnce(new CatalogError('Sin conexión', 'offline'))
    await expect(lookupIsbn(ISBN)).rejects.toMatchObject({ kind: 'offline' })
    bne.mockRejectedValueOnce(new CatalogError('500', 'server'))
    await expect(lookupIsbn(ISBN)).rejects.toMatchObject({ kind: 'server' })
  })
})
