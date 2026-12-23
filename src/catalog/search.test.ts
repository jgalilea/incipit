import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'

vi.mock('./enrich', () => ({ enrichBook: vi.fn(async () => false) }))
vi.mock('./openLibrary', async (orig) => ({ ...(await orig<typeof import('./openLibrary')>()), getWork: vi.fn(async () => null) }))

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('añadir desde Buscar', () => {
  it('un doble toque no crea dos libros', async () => {
    const { addFromSearch } = await import('./search')
    const hit = { workId: 'OL1W', title: 'Dune', authors: ['Frank Herbert'], editions: 1 }
    const [a, b] = await Promise.all([addFromSearch(hit, 'read', '2026-12-23'), addFromSearch(hit, 'read', '2026-12-23')])
    expect(a.id).toBe(b.id)
    expect((await db.books.toArray()).filter((x) => !x.deleted)).toHaveLength(1)
  })
})

describe('la saga que enseñaba la lista', () => {
  it('se guarda al añadir, aunque completar el libro no la encuentre (o falle)', async () => {
    const { addFromSearch } = await import('./search')
    const hit = { workId: 'OL5735360W', title: 'En llamas', authors: ['Suzanne Collins'], editions: 1 }
    const book = await addFromSearch(hit, 'reading', '2026-12-23', null, { series: { name: 'Los juegos del hambre', index: '2' } })
    expect(await db.books.get(book.id)).toMatchObject({ series: 'Los juegos del hambre', seriesIndex: '2', seriesSource: 'wikidata' })
  })

  it('sin saga en la lista, el libro se añade sin saga', async () => {
    const { addFromSearch } = await import('./search')
    const book = await addFromSearch({ workId: 'OL2W', title: 'Nada', authors: ['Carmen Laforet'], editions: 1 }, 'toRead', '2026-12-23')
    expect((await db.books.get(book.id))!.series).toBeUndefined()
  })
})

describe('añadir con la edición ya resuelta en la ficha previa', () => {
  it('se aplica en el acto, queda fijada si la eligió el usuario y conserva la saga de la lista', async () => {
    const { addFromSearch } = await import('./search')
    const { enrichBook } = await import('./enrich')
    const hit = { workId: 'OL1W', title: 'Dune', authors: ['Frank Herbert'], editions: 1 }
    const resolved = {
      found: true as const,
      workId: 'OL1W',
      work: { key: '/works/OL1W', title: 'Dune', first_publish_date: '1965' },
      authors: ['Frank Herbert'],
      via: 'search' as const,
      confidence: 'high' as const,
      main: null,
      fellBackToOriginal: false,
      editions: [],
    }
    const book = await addFromSearch(hit, 'toRead', '2026-12-24', resolved as never, { pinned: true, series: { name: 'Crónicas de Dune', index: '1' } })
    expect(await db.books.get(book.id)).toMatchObject({ workId: 'OL1W', editionPinned: true, series: 'Crónicas de Dune', match: { state: 'matched', reviewed: true } })
    expect(vi.mocked(enrichBook)).toHaveBeenCalledWith(book.id)
  })
})
