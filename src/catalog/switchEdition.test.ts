/** Al cambiar de edición, lo que la nueva no tiene se vacía (fase 5: antes se quedaba lo de la anterior). */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { addBook, restore, updateBook } from '../db/repo'
import { addFromSearch } from './search'
import { applyMatch, chooseEdition } from './apply'
import type { Candidate } from './edition'
import type { MatchResult } from './match'

vi.mock('./enrich', async (original) => ({ ...(await original<typeof import('./enrich')>()), enrichBook: vi.fn(async () => false) }))

/** Una edición sin páginas, ISBN, editorial ni año. */
const bare: Candidate = { edition: { key: '/books/OL2M', title: 'Duna de bolsillo' }, score: 1, flags: [] } as unknown as Candidate
const OLD = { editionId: 'OL1M', pages: 700, isbn: '9788497596824', publisher: 'Debolsillo', year: 2005 }
const match = (main: Candidate): MatchResult =>
  ({ found: true, workId: 'OL1W', work: { key: '/works/OL1W', title: 'Dune' }, authors: ['Frank Herbert'], main, confidence: 'high', via: 'search', fellBackToOriginal: false }) as unknown as MatchResult

const make = (extra = {}) =>
  addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'search', workId: 'OL1W', match: { state: 'matched' }, ...OLD, ...extra } as never, 'toRead', '2026-01-01')
const get = async (id: string) => (await db.books.get(id))!
const emptied = { pages: undefined, isbn: undefined, publisher: undefined, year: undefined }

beforeEach(async () => {
  await db.books.clear()
  await db.readings.clear()
})

describe('cambiar de edición', () => {
  it('elegirla en la ficha vacía lo que no tiene, con reloj de usuario, y se puede deshacer', async () => {
    const book = await make({ pages: 640, manualPages: true })
    const before = await get(book.id)
    await chooseEdition(before, bare)
    const after = await get(book.id)
    expect(after).toMatchObject({ editionId: 'OL2M', title: 'Duna de bolsillo', editionPinned: true, ...emptied })
    expect(after.manualPages).toBeUndefined()
    // Lo vaciado cuenta como decidido ahora: viaja a los demás dispositivos.
    for (const k of ['pages', 'isbn', 'publisher', 'year', 'editionId']) expect(after.clocks![k], k).toBe(after.updatedAt)
  })

  it('deshacer devuelve las páginas vaciadas al cambiar de edición', async () => {
    const book = await make()
    const snap = await updateBook(book.id, { editionId: 'OL2M', editionPinned: true, ...emptied })
    await restore(snap)
    expect(await get(book.id)).toMatchObject(OLD)
  })

  it('emparejar con otra edición (volver a la automática, Revisar) tampoco deja las de la anterior', async () => {
    const book = await make()
    await applyMatch(book.id, match(bare), { replaceManual: true })
    const after = await get(book.id)
    expect(after).toMatchObject({ editionId: 'OL2M', ...emptied })
    expect(after.clocks!.pages).toBe(after.updatedAt)
  })

  it('sin edición anterior, las páginas de Goodreads se conservan', async () => {
    const book = await make({ editionId: undefined })
    await applyMatch(book.id, match(bare), { automatic: true })
    expect(await get(book.id)).toMatchObject({ editionId: 'OL2M', pages: 700, isbn: OLD.isbn })
  })

  it('añadir con una edición elegida sin ISBN no se queda con el del resultado de la búsqueda', async () => {
    const hit = { workId: 'OL1W', title: 'Dune', authors: ['Frank Herbert'], isbn: '9780000000000' }
    const book = await addFromSearch(hit as never, 'toRead', '2026-01-01', match(bare), { pinned: true })
    expect(book).toMatchObject({ editionId: 'OL2M', editionPinned: true })
    expect(book.isbn).toBeUndefined()
  })
})
