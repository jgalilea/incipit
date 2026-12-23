import { describe, expect, it } from 'vitest'
import type { Book } from '../../lib/model'
import { sortBooks } from './Shelf'

const book = (id: string, title: string, addedAt: string, series?: string, seriesIndex?: string): Book => ({
  id,
  updatedAt: 0,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title,
  authors: ['X'],
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt,
  source: 'manual',
  series,
  seriesIndex,
})
const books = [
  book('a', 'Bravo', '2026-02-01', 'Saga', '2'),
  book('b', 'Alfa', '2026-03-01'),
  book('c', 'Charlie', '2026-01-01', 'Saga', '1'),
]
const ids = (l: Book[]) => l.map((b) => b.id)

describe('orden de los estantes, en los dos sentidos', () => {
  it('fecha: de más reciente a más antiguo y al revés', () => {
    expect(ids(sortBooks(books, 'added', new Map()))).toEqual(['b', 'a', 'c'])
    expect(ids(sortBooks(books, 'added', new Map(), true))).toEqual(['c', 'a', 'b'])
  })
  it('título: A–Z y Z–A', () => {
    expect(ids(sortBooks(books, 'title', new Map()))).toEqual(['b', 'a', 'c'])
    expect(ids(sortBooks(books, 'title', new Map(), true))).toEqual(['c', 'a', 'b'])
  })
  it('nota: de mayor a menor y al revés; sin nota, siempre al final', () => {
    const rated = [
      { ...books[0]!, rating: 7 },
      { ...books[1]!, rating: 0 },
      { ...books[2]!, rating: 9 },
    ]
    expect(ids(sortBooks(rated, 'rating', new Map()))).toEqual(['c', 'a', 'b'])
    expect(ids(sortBooks(rated, 'rating', new Map(), true))).toEqual(['a', 'c', 'b'])
  })
  it('saga: por tomo en los dos sentidos; sin saga, siempre al final', () => {
    expect(ids(sortBooks(books, 'series', new Map()))).toEqual(['c', 'a', 'b'])
    expect(ids(sortBooks(books, 'series', new Map(), true))).toEqual(['a', 'c', 'b'])
  })
})
