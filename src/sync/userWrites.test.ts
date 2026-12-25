/**
 * Lo que decide el usuario se queda (segunda revisión independiente, 25-12-2026). Dos dispositivos con
 * su motor, contra el Worker de verdad; las fuentes, simuladas.
 */
import { describe, expect, it, vi } from 'vitest'
import { EDITION_FIELDS } from '../lib/groups'
import { manualOf, marks, noMarks } from '../lib/manual'
import { activate, device, linkWithKey, on, setupDevices, sync, TODAY, type Device } from './testing'

// Compartidas entre dispositivos: cada uno vuelve a cargar los módulos.
const src = vi.hoisted(() => ({
  /** Algo que pasa mientras Wikidata contesta. */
  meanwhile: null as null | (() => Promise<unknown>),
  series: undefined as unknown,
  genre: 'literatura fantástica',
}))
vi.mock('../catalog/bne', async (original) => ({
  ...(await original<typeof import('../catalog/bne')>()),
  bneByIsbn: vi.fn(async () => ({ title: 'La casa de los espíritus', pages: 300 })),
}))
vi.mock('../catalog/covers', () => ({ checkCover: async () => true }))
vi.mock('../lib/appearance', async (original) => ({ ...(await original<typeof import('../lib/appearance')>()), applyAppearance: () => undefined }))
vi.mock('../catalog/wikidata', async (original) => ({
  ...(await original<typeof import('../catalog/wikidata')>()),
  findWikidata: vi.fn(async () => {
    await src.meanwhile?.()
    return { item: 'Q1', countries: ['España'], series: src.series }
  }),
  latinAuthorNames: vi.fn(async () => new Map()),
  wikidataForWorks: vi.fn(async () => new Map()),
  wikidataGenres: vi.fn(async (items: string[]) => new Map(items.map((q) => [q, [src.genre]]))),
}))
vi.mock('../catalog/openLibrary', async (original) => ({
  ...(await original<typeof import('../catalog/openLibrary')>()),
  getWork: vi.fn(async () => ({ key: '/works/OL1W', title: 'Casa de los espíritus' })),
  getAuthor: vi.fn(async () => null),
  getEditions: vi.fn(async () =>
    [
      { key: '/books/OL1M', title: 'Casa de los espíritus', publishers: ['España'], isbn_13: ['9788423344178'] },
      { key: '/books/OL2M', title: 'Casa argentina', publishers: ['Argentina'], isbn_13: ['9789870000013'], number_of_pages: 222 },
    ].map((e) => ({ ...e, covers: [1], languages: [{ key: '/languages/spa' }] })),
  ),
}))

setupDevices()

const WIKIDATA_SERIES = { item: 'Q9', name: 'Saga de Wikidata', index: '3', spanish: true }
const get = async (d: Device, id: string) => (await d.db.books.get(id))!

async function pair(extra: Record<string, unknown> = {}) {
  Object.assign(src, { meanwhile: null, series: undefined, genre: 'literatura fantástica' })
  const movil = await device('movil')
  const { id } = await movil.repo.addBook(
    { title: 'Casa de los espíritus', authors: ['Isabel Allende'], workId: 'OL1W', editionId: 'OL1M', publisher: 'España', isbn: '9788423344178', source: 'search', ...extra },
    'toRead',
    TODAY,
  )
  const key = await activate(movil)
  const tableta = await device('tableta')
  await linkWithKey(tableta, key)
  return { movil, tableta, id }
}

async function settle(a: Device, b: Device) {
  for (const d of [a, b, a, b]) await sync(d)
}
/** Iguales en los dos. */
async function both(a: Device, b: Device, id: string) {
  await settle(a, b)
  const x = await get(a, id)
  expect(await get(b, id)).toEqual(x)
  return x
}
/** «Cambiar edición» eligiendo la que ya se ve (lo que escribe EditionPicker). */
const pinShown = (d: Device, id: string) =>
  d.repo.updateBook(id, { editionId: 'OL1M', title: 'Casa de los espíritus', publisher: 'España', isbn: '9788423344178', editionPinned: true, ...noMarks(EDITION_FIELDS) })

describe('una marca por dato', () => {
  it('páginas escritas en uno y título en el otro: se quedan los dos valores y las dos marcas', async () => {
    const { movil, tableta, id } = await pair()
    await movil.repo.updateBook(id, { pages: 42, ...marks(['pages']) })
    await tableta.repo.updateBook(id, { title: 'MI TÍTULO', ...marks(['title']) })
    expect(manualOf(await both(movil, tableta, id))).toEqual(['title', 'pages'])
    await on(movil, () => movil.enrich.enrichBook(id))
    expect(await both(movil, tableta, id)).toMatchObject({ title: 'MI TÍTULO', pages: 42 })
  })

  it('quitar una marca (deshacer, «Cambiar edición») también viaja', async () => {
    const { movil, tableta, id } = await pair()
    const undo = await movil.repo.updateBook(id, { pages: 42, ...marks(['pages']) })
    await settle(movil, tableta)
    await movil.repo.restore(undo)
    expect(manualOf(await both(movil, tableta, id))).toEqual([])
    await tableta.repo.updateBook(id, { title: 'MI TÍTULO', ...marks(['title']) })
    await settle(movil, tableta)
    await pinShown(movil, id)
    expect(manualOf(await both(movil, tableta, id))).toEqual([])
  })
})

describe('confirmar lo que ya estaba también gana a lo automático', () => {
  it('fijar la edición que se ve, mientras el otro aplica «También los que tengo»: se queda la fijada, entera', async () => {
    const { movil, tableta, id } = await pair({ enrichedAt: 5 })
    await pinShown(movil, id)
    await tableta.db.settings.put({ id: 'settings', updatedAt: 1, deleted: 0, country: 'AR' } as never)
    await on(tableta, () => tableta.recountry.startCountryJob())
    expect((await get(tableta, id)).editionId).toBe('OL2M')
    const book = await both(movil, tableta, id)
    expect(book).toMatchObject({ editionPinned: true, editionId: 'OL1M', publisher: 'España', title: 'Casa de los espíritus', isbn: '9788423344178' })
    expect(book.pages).toBeUndefined()
  })

  it('una saga escrita sin número no recibe el de la automática; el reloj del campo vacío viaja', async () => {
    const { movil, tableta, id } = await pair()
    src.series = WIKIDATA_SERIES
    await movil.repo.updateBook(id, { series: 'MI SAGA', seriesIndex: undefined, seriesSource: 'manual' })
    await on(tableta, () => tableta.enrich.enrichBook(id))
    const book = await both(movil, tableta, id)
    expect(book).toMatchObject({ series: 'MI SAGA', seriesSource: 'manual' })
    expect(book.seriesIndex).toBeUndefined()
    expect((book as unknown as { clocks: Record<string, number> }).clocks.seriesIndex).toBeGreaterThan(1e12)
  })

  it('un dato escrito igual al que había gana, con su marca, a lo automático', async () => {
    const { movil, tableta, id } = await pair()
    await movil.repo.updateBook(id, { title: 'Casa de los espíritus', ...marks(['title']) })
    await on(tableta, () => tableta.enrich.enrichBook(id))
    expect((await get(tableta, id)).title).toBe('La casa de los espíritus')
    expect(await both(movil, tableta, id)).toMatchObject({ title: 'Casa de los espíritus', manualTitle: true })
  })

  it('unos géneros puestos a mano iguales a los que había ganan a los automáticos', async () => {
    const { movil, tableta, id } = await pair({ genres: { ids: ['horror'], source: 'manual' } })
    await movil.repo.updateBook(id, { genres: { ids: ['horror'], source: 'manual' } })
    await tableta.db.books.put((await import('./clocks')).automatic({ ...(await get(tableta, id)), genres: { ids: ['scifi'], source: 'auto' }, updatedAt: Date.now() }))
    expect((await both(movil, tableta, id)).genres).toEqual({ ids: ['horror'], source: 'manual' })
  })

  it('al añadir con la edición fijada, el grupo entero queda decidido, también lo vacío', async () => {
    const d = await device('movil')
    const { id } = await d.repo.addBook({ title: 'X', authors: [], editionId: 'OL1M', editionPinned: true, source: 'search' }, 'toRead', TODAY)
    const clocks = ((await get(d, id)) as unknown as { clocks: Record<string, number> }).clocks
    for (const f of ['editionPinned', 'editionId', 'title', 'pages', 'coverId', 'isbn', 'publisher', 'year', 'manualPages'])
      expect(clocks[f], f).toBeGreaterThan(1e12)
  })
})

describe('deshacer con campos que van juntos', () => {
  it('deshacer una saga la devuelve entera', async () => {
    const { movil, tableta, id } = await pair({ series: 'Vieja', seriesIndex: '2', seriesSource: 'wikidata' })
    const undo = await movil.repo.updateBook(id, { series: 'MI SAGA', seriesSource: 'manual' })
    await settle(movil, tableta)
    await movil.repo.restore(undo)
    expect(await both(movil, tableta, id)).toMatchObject({ series: 'Vieja', seriesIndex: '2', seriesSource: 'wikidata' })
  })

  it('si el otro confirma después el mismo dato, deshacer no se lo lleva', async () => {
    const { movil, tableta, id } = await pair()
    const undo = await movil.repo.updateBook(id, { pages: 42, ...marks(['pages']) })
    await settle(movil, tableta)
    await tableta.repo.updateBook(id, { pages: 42, ...marks(['pages']) })
    await settle(movil, tableta)
    await movil.repo.restore(undo)
    expect(await both(movil, tableta, id)).toMatchObject({ pages: 42, manualPages: true })
  })
})

describe('ajustes: solo se guarda lo elegido', () => {
  it('cambiar el tema en un aparato no pisa el país elegido en otro', async () => {
    const { movil, tableta } = await pair()
    await movil.settings.saveSettings({ country: 'AR' })
    await tableta.settings.saveSettings({ theme: 'dark' })
    await settle(movil, tableta)
    for (const d of [movil, tableta]) expect(await d.db.settings.get('settings')).toMatchObject({ country: 'AR', theme: 'dark' })
    expect(await tableta.db.settings.get('settings')).not.toHaveProperty('accent')
    expect(await tableta.settings.loadSettings()).toMatchObject({ accent: 'blue', defaultUnit: 'percent' })
  })
})

describe('la saga escrita mientras se pregunta', () => {
  it('completar no la pisa', async () => {
    const { movil, id } = await pair()
    src.series = WIKIDATA_SERIES
    src.meanwhile = () => movil.repo.updateBook(id, { series: 'MI SAGA', seriesIndex: '1', seriesSource: 'manual' })
    await on(movil, () => movil.enrich.enrichBook(id))
    expect(await get(movil, id)).toMatchObject({ series: 'MI SAGA', seriesIndex: '1', seriesSource: 'manual' })
  })
})

describe('fundir gemelos', () => {
  for (const older of ['automático', 'elegido'] as const) {
    it(`la saga puesta a mano y la edición fijada se quedan enteras (el elegido es el ${older === 'elegido' ? 'más antiguo' : 'más nuevo'})`, async () => {
      const d = await device('movil')
      const plain = { title: 'Casa de los espíritus', authors: [], workId: 'OL1W', editionId: 'OL1M', publisher: 'España', pages: 100, series: 'Auto', seriesIndex: '7', seriesSource: 'wikidata' as const, source: 'search' as const }
      const chosen = { title: 'Casa argentina', authors: [], workId: 'OL1W', editionId: 'OL2M', editionPinned: true, publisher: 'Argentina', series: 'MI SAGA', seriesSource: 'manual' as const, source: 'search' as const }
      const a = await d.repo.addBook({ ...plain, addedAt: older === 'elegido' ? '2026-02-02' : '2020-01-01' }, 'toRead', TODAY)
      const b = await d.repo.addBook({ ...chosen, addedAt: older === 'elegido' ? '2020-01-01' : '2026-02-02' }, 'toRead', TODAY)
      const kept = await get(d, await d.duplicates.mergeDuplicates(await get(d, b.id)))
      expect([a.id, b.id]).toContain(kept.id)
      expect(kept).toMatchObject({ series: 'MI SAGA', seriesSource: 'manual', editionId: 'OL2M', editionPinned: true, publisher: 'Argentina', title: 'Casa argentina' })
      expect(kept.seriesIndex).toBeUndefined()
      expect(kept.pages).toBeUndefined()
    })
  }
})
