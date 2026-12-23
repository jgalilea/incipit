import { describe, expect, it } from 'vitest'
import type { Book } from '../lib/model'
import { AUTHORS_FIX, ENRICH_FIX, needsEnrichment } from './enrichState'

const book = (o: Partial<Book> = {}): Book => ({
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
  workId: 'OL1W',
  match: { state: 'matched' },
  ...o,
})

describe('¿hay que completar el libro?', () => {
  it('sí, si tiene obra o ISBN y nunca se completó', () => {
    expect(needsEnrichment(book())).toBe(true)
    expect(needsEnrichment(book({ workId: undefined, isbn: '9788423342518' }))).toBe(true)
  })

  it('no, si ya se completó después del último arreglo', () => {
    expect(needsEnrichment(book({ enrichedAt: ENRICH_FIX + 1 }))).toBe(false)
  })

  it('los completados antes de romanizar autores se repasan solo si tienen alguno en otro alfabeto', () => {
    expect(AUTHORS_FIX).toBeLessThanOrEqual(Date.now())
    const before = Math.max(ENRICH_FIX, AUTHORS_FIX - 1000)
    expect(needsEnrichment(book({ enrichedAt: before, authors: ['Лев Толстой'] }))).toBe(true)
    expect(needsEnrichment(book({ enrichedAt: before, authors: ['Leo Tolstoy'] }))).toBe(false)
    expect(needsEnrichment(book({ enrichedAt: AUTHORS_FIX + 1, authors: ['Лев Толстой'] }))).toBe(false)
    expect(needsEnrichment(book({ enrichedAt: before, authors: ['Лев Толстой'], workId: undefined, isbn: '9788423342518' }))).toBe(false)
  })

  it('un libro recién completado no vuelve a la cola (la fecha del arreglo no puede estar en el futuro)', () => {
    // Con la fecha en el futuro, cada apertura de la app repasaba toda la biblioteca contra Wikidata.
    expect(ENRICH_FIX).toBeLessThanOrEqual(Date.now())
    expect(needsEnrichment(book({ enrichedAt: Date.now() }))).toBe(false)
  })

  it('los completados antes del arreglo se repasan, pero solo si tienen obra', () => {
    expect(needsEnrichment(book({ enrichedAt: ENRICH_FIX - 1 }))).toBe(true)
    expect(needsEnrichment(book({ enrichedAt: ENRICH_FIX - 1, workId: undefined, isbn: '9788423342518' }))).toBe(false)
  })

  it('no, si está borrado, sin obra ni ISBN, o pendiente de emparejar', () => {
    expect(needsEnrichment(book({ deleted: 1 }))).toBe(false)
    expect(needsEnrichment(book({ workId: undefined }))).toBe(false)
    expect(needsEnrichment(book({ match: { state: 'pending' } }))).toBe(false)
  })

  it('los libros sin emparejamiento (alta desde Buscar) también se completan', () => {
    expect(needsEnrichment(book({ match: undefined }))).toBe(true)
    expect(needsEnrichment(book({ match: { state: 'notFound' }, workId: undefined, isbn: '9788423342518' }))).toBe(true)
  })
})
