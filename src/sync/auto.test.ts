/**
 * Lo automático no pisa lo que escribe el usuario en otro dispositivo (revisión independiente,
 * 25-12-2026). Dos dispositivos con su motor, contra el Worker de verdad; las fuentes, simuladas.
 */
import { describe, expect, it, vi } from 'vitest'
import { activate, device, linkWithKey, on, setupDevices, sync, TODAY, type Device } from './testing'

// Compartidas entre dispositivos: cada uno vuelve a cargar los módulos.
const src = vi.hoisted(() => ({ bneTitle: 'La casa de los espíritus', genre: 'literatura fantástica', match: null as unknown }))
vi.mock('../catalog/bne', async (original) => ({
  ...(await original<typeof import('../catalog/bne')>()),
  bneByIsbn: vi.fn(async () => ({ title: src.bneTitle, pages: 300 })),
}))
vi.mock('../catalog/wikidata', async (original) => ({
  ...(await original<typeof import('../catalog/wikidata')>()),
  findWikidata: vi.fn(async () => ({ item: 'Q1', countries: ['España'] })),
  latinAuthorNames: vi.fn(async () => new Map()),
  wikidataForWorks: vi.fn(async () => new Map()),
  wikidataGenres: vi.fn(async (items: string[]) => new Map(items.map((q) => [q, [src.genre]]))),
}))
vi.mock('../catalog/openLibrary', async (original) => ({
  ...(await original<typeof import('../catalog/openLibrary')>()),
  getWork: vi.fn(async () => ({ key: '/works/OL1W', title: 'Casa de los espíritus' })),
  getAuthor: vi.fn(async () => null),
  getEditions: vi.fn(async () => []),
}))
vi.mock('../catalog/match', () => ({ matchBook: vi.fn(async () => src.match) }))

setupDevices()

/** Dos dispositivos vinculados con el mismo libro, sin completar. */
async function pair(extra: Record<string, unknown> = {}) {
  src.bneTitle = 'La casa de los espíritus'
  src.genre = 'literatura fantástica'
  const movil = await device('movil')
  const { id } = await movil.repo.addBook(
    { title: 'Casa de los espíritus', authors: ['Carmen Laforet'], workId: 'OL1W', editionId: 'OL1M', isbn: '9788423344178', source: 'search', ...extra },
    'toRead',
    TODAY,
  )
  const key = await activate(movil)
  const tableta = await device('tableta')
  await linkWithKey(tableta, key)
  return { movil, tableta, id }
}

const get = async (d: Device, id: string) => (await d.db.books.get(id))!
/** Lo que hace «Editar» y el editor de géneros. */
const typeByHand = (d: Device, id: string) =>
  d.repo.updateBook(id, { title: 'La casa (mi título)', manualTitle: true, genres: { ids: ['horror'], source: 'manual' } })
const typed = { title: 'La casa (mi título)', manualTitle: true, genres: { ids: ['horror'], source: 'manual' } }

/** Los dos acaban iguales y sin nada pendiente. */
async function settle(a: Device, b: Device, id: string) {
  for (const d of [a, b, a, b]) await sync(d)
  const x = await get(a, id)
  expect(await get(b, id)).toEqual(x)
  expect(x.dirty ?? 0).toBe(0)
  return x
}

describe('lo automático contra lo escrito en otro dispositivo', () => {
  for (const first of ['movil', 'tableta'] as const) {
    it(`completar un libro después no pisa el título ni los géneros escritos sin conexión (sube antes: ${first})`, async () => {
      const { movil, tableta, id } = await pair()
      await typeByHand(movil, id)
      await on(tableta, () => tableta.enrich.enrichBook(id))
      expect((await get(tableta, id)).title).toBe('La casa de los espíritus')
      const order = first === 'movil' ? ([movil, tableta] as const) : ([tableta, movil] as const)
      const result = await settle(...order, id)
      expect(result).toMatchObject(typed)
      // Lo que el usuario no tocó sí llega de lo automático.
      expect(result).toMatchObject({ pages: 300, countries: ['España'] })
    })
  }

  it('emparejar en segundo plano (cola) tampoco', async () => {
    const { movil, tableta, id } = await pair({ workId: undefined, editionId: undefined, match: { state: 'pending' } })
    await movil.repo.updateBook(id, { title: 'La casa (mi título)', pages: 99, manualTitle: true, manualPages: true })
    src.match = {
      found: true,
      workId: 'OL1W',
      work: { key: '/works/OL1W', title: 'Casa de los espíritus' },
      authors: ['Carmen Laforet'],
      main: { edition: { key: '/books/OL9M', title: 'Casa del catálogo', number_of_pages: 280 }, score: 1, flags: [] },
      confidence: 'high',
      via: 'isbn',
      fellBackToOriginal: false,
    }
    await on(tableta, async () => tableta.queue.processBook(await get(tableta, id)))
    expect((await get(tableta, id)).title).toBe('Casa del catálogo')
    expect(await settle(movil, tableta, id)).toMatchObject({ title: 'La casa (mi título)', pages: 99, editionId: 'OL9M', match: { state: 'matched' } })
  })

  it('heredar el género de la saga no pisa el puesto a mano', async () => {
    const { movil, tableta, id } = await pair({ workId: undefined, series: 'Saga', genres: { ids: [], source: 'auto' } })
    for (const n of ['2', '3']) {
      await tableta.repo.addBook({ title: `Tomo ${n}`, authors: [], series: 'Saga', source: 'manual', genres: { ids: ['scifi'], source: 'auto' } }, 'toRead', TODAY)
    }
    await movil.repo.updateBook(id, { genres: { ids: ['horror'], source: 'manual' } })
    // La tableta completa un tomo: la saga hereda también el que aún no sabe que se cambió.
    const other = await tableta.repo.addBook({ title: 'Tomo 4', authors: [], series: 'Saga', isbn: '9788423344178', source: 'manual' }, 'toRead', TODAY)
    src.genre = 'nada que valga'
    await on(tableta, () => tableta.enrich.enrichBook(other.id))
    expect((await get(tableta, id)).genres).toEqual({ ids: ['scifi'], source: 'auto' })
    expect((await settle(movil, tableta, id)).genres).toEqual({ ids: ['horror'], source: 'manual' })
  })

  it('fundir gemelos al emparejar no pisa con géneros automáticos los puestos a mano', async () => {
    const { movil, tableta, id } = await pair({ addedAt: '2020-01-01' })
    const twin = await tableta.repo.addBook({ title: 'Casa de los espíritus', authors: [], workId: 'OL1W', source: 'manual', genres: { ids: ['scifi'], source: 'auto' } }, 'toRead', TODAY)
    await movil.repo.updateBook(id, { genres: { ids: ['horror'], source: 'manual' } })
    expect(await tableta.duplicates.mergeDuplicates(await get(tableta, twin.id))).toBe(id)
    expect((await get(tableta, id)).genres).toEqual({ ids: ['scifi'], source: 'auto' })
    expect((await settle(movil, tableta, id)).genres).toEqual({ ids: ['horror'], source: 'manual' })
  })
})

describe('lo que sigue igual', () => {
  it('lo automático en los dos a la vez, con resultados distintos, acaba igual en los dos', async () => {
    const { movil, tableta, id } = await pair()
    await on(movil, () => movil.enrich.enrichBook(id))
    src.bneTitle = 'Los espíritus de la casa'
    src.genre = 'novela policiaca'
    await on(tableta, () => tableta.enrich.enrichBook(id))
    const result = await settle(movil, tableta, id)
    expect(['La casa de los espíritus', 'Los espíritus de la casa']).toContain(result.title)
    // Y después, el usuario sigue mandando.
    await typeByHand(tableta, id)
    expect(await settle(movil, tableta, id)).toMatchObject(typed)
  })

  it('completar con lo del usuario ya recibido no lo cambia', async () => {
    const { movil, tableta, id } = await pair()
    await typeByHand(movil, id)
    await sync(movil)
    await sync(tableta)
    await on(tableta, () => tableta.enrich.enrichBook(id))
    expect(await settle(movil, tableta, id)).toMatchObject(typed)
  })

  it('borrado en uno y completado en el otro: sigue borrado, y deshacer lo recupera', async () => {
    const { movil, tableta, id } = await pair()
    const { undo } = await movil.repo.deleteBook(id)
    await on(tableta, () => tableta.enrich.enrichBook(id))
    expect((await settle(movil, tableta, id)).deleted).toBe(1)
    await movil.repo.restore(undo)
    expect(await settle(movil, tableta, id)).toMatchObject({ deleted: 0, title: 'La casa de los espíritus' })
  })

  it('deshacer una edición hecha antes de que llegue lo automático', async () => {
    const { movil, tableta, id } = await pair()
    const undo = await movil.repo.updateBook(id, { title: 'La casa (mi título)', manualTitle: true })
    await on(tableta, () => tableta.enrich.enrichBook(id))
    await settle(movil, tableta, id)
    await movil.repo.restore(undo)
    expect(await settle(movil, tableta, id)).toMatchObject({ title: 'Casa de los espíritus' })
  })
})
