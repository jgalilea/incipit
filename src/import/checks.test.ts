import { describe, expect, it } from 'vitest'
import type { Book } from '../lib/model'
import { missingData, toCheck } from './stats'

const book = (o: Partial<Book>): Book => ({
  id: 'b',
  updatedAt: 0,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title: 'Nada',
  authors: ['Carmen Laforet'],
  status: 'read',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'goodreads',
  ...o,
})

describe('libros por revisar', () => {
  it('faltan páginas, o portada si viene del catálogo', () => {
    expect(missingData(book({ workId: 'OL1W', enrichedAt: 1 }))).toEqual(['pages', 'cover'])
    expect(missingData(book({ workId: 'OL1W', enrichedAt: 1, pages: 300, coverId: 5 }))).toEqual([])
    // A mano y sin catálogo: la portada tipográfica es lo normal.
    expect(missingData(book({ source: 'manual', pages: 100 }))).toEqual([])
  })
  it('no avisa mientras aún pueden llegar los datos, ni si el usuario lo dio por bueno', () => {
    expect(missingData(book({ workId: 'OL1W' }))).toEqual([])
    expect(missingData(book({ workId: 'OL1W', enrichedAt: 1, match: { state: 'pending' } }))).toEqual([])
    expect(missingData(book({ workId: 'OL1W', enrichedAt: 1, dataReviewed: true }))).toEqual([])
  })
  it('dudoso: confianza media sin revisar', () => {
    expect(toCheck(book({ match: { state: 'matched', confidence: 'medium' }, pages: 1, coverId: 1 })).doubtful).toBe(true)
    expect(toCheck(book({ match: { state: 'matched', confidence: 'medium', reviewed: true } })).doubtful).toBe(false)
  })
})
