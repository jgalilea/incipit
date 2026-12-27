/**
 * Lo que el usuario pide (otro idioma, otro país) gana aunque otro dispositivo, sin saberlo, haya
 * completado la edición anterior mientras tanto (revisión de la fase 5). Flujos de verdad, con horas
 * entre un paso y otro; las fuentes, simuladas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { activate, device, linkWithKey, on, setupDevices, sync, TODAY, type Device } from './testing'

const src = vi.hoisted(() => ({ match: null as unknown, editions: [] as unknown[] }))
vi.mock('../catalog/match', () => ({
  matchBook: vi.fn(async () => {
    if (!src.match) throw Object.assign(new Error('sin respuesta'), { kind: 'server' })
    return src.match
  }),
}))
vi.mock('../catalog/bne', async (original) => ({ ...(await original<typeof import('../catalog/bne')>()), bneByIsbn: vi.fn(async () => null) }))
vi.mock('../catalog/wikidata', async (original) => ({
  ...(await original<typeof import('../catalog/wikidata')>()),
  findWikidata: vi.fn(async () => ({ item: 'Q1', countries: ['España'] })),
  latinAuthorNames: vi.fn(async () => new Map()),
  wikidataForWorks: vi.fn(async () => new Map()),
  wikidataGenres: vi.fn(async () => new Map()),
}))
vi.mock('../catalog/openLibrary', async (original) => ({
  ...(await original<typeof import('../catalog/openLibrary')>()),
  getWork: vi.fn(async () => ({ key: '/works/OL1W', title: 'Dune' })),
  getAuthor: vi.fn(async () => null),
  getEditions: vi.fn(async () => src.editions),
}))

setupDevices()

const HOUR = 3_600_000
/** Pasan unas horas (solo la hora: IndexedDB necesita los temporizadores de verdad). */
const later = (hours: number) => vi.setSystemTime(Date.now() + hours * HOUR)

const edition = (id: string, title: string, isbn: string, lang: string) => ({
  key: `/books/${id}`,
  title,
  isbn_13: [isbn],
  languages: [{ key: `/languages/${lang}` }],
  number_of_pages: 500,
})
const SPAIN = edition('OL1M', 'Duna', '9788497596824', 'spa')
const MEXICO = edition('OL2M', 'Duna mexicana', '9786073128094', 'spa')
const ENGLISH = edition('OL3M', 'Dune English', '9780441172719', 'eng')
const found = (main: ReturnType<typeof edition>) => ({
  found: true,
  workId: 'OL1W',
  work: { key: '/works/OL1W', title: 'Dune' },
  authors: ['Frank Herbert'],
  main: { edition: main, score: 1, flags: [] },
  confidence: 'high',
  via: 'isbn',
  fellBackToOriginal: false,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  src.match = found(SPAIN)
  src.editions = [SPAIN, MEXICO]
})
afterEach(() => void vi.useRealTimers())

const get = async (d: Device, id: string) => (await d.db.books.get(id))!

/** Dos dispositivos sincronizados con el libro ya emparejado con la edición de España. */
async function pair() {
  const a = await device('a')
  const { id } = await a.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'goodreads', match: { state: 'pending' } }, 'toRead', TODAY)
  const key = await activate(a)
  later(1)
  await on(a, async () => a.queue.processBook(await get(a, id)))
  await sync(a)
  const b = await device('b')
  await linkWithKey(b, key)
  return { a, b, id }
}

async function complete(d: Device, id: string, times: number) {
  for (let i = 0; i < times; i++) {
    later(1)
    await on(d, () => d.enrich.enrichBook(id))
  }
}

/** Lo que hace «Original» en «Idioma por saga» (Revisar). */
async function askOriginal(d: Device, id: string) {
  const b = await get(d, id)
  await d.db.books.put({ ...b, language: 'original', match: { ...b.match!, state: 'pending', attempts: 0 }, updatedAt: d.repo.stamp() })
}

async function converge(first: Device, second: Device, id: string) {
  for (const d of [first, second, first, second]) await sync(d)
  const book = await get(first, id)
  expect(await get(second, id)).toEqual(book)
  return book
}

const CASES = [0, 1, 2, 3, 4, 5].flatMap((times) => (['a', 'b'] as const).map((first) => [times, first] as const))

describe('pedir otra edición frente a completar la anterior', () => {
  it.each(CASES)('idioma original, con %i completados en el otro (sube antes: %s)', async (times, first) => {
    const { a, b, id } = await pair()
    later(2)
    await complete(b, id, times)
    later(3)
    await askOriginal(a, id)
    src.match = found(ENGLISH)
    await on(a, async () => a.queue.processBook(await get(a, id)))
    const book = await converge(...(first === 'a' ? ([a, b] as const) : ([b, a] as const)), id)
    expect(book).toMatchObject({ language: 'original', editionId: 'OL3M', title: 'Dune English', isbn: '9780441172719', match: { state: 'matched' } })
    expect(book.enrichedAt).toBeUndefined()
  })

  it.each(CASES)('otro país, con %i completados en el otro (sube antes: %s)', async (times, first) => {
    const { a, b, id } = await pair()
    later(2)
    await complete(b, id, times)
    later(3)
    await on(a, async () => {
      await a.db.settings.put({ id: 'settings', country: 'MX', updatedAt: a.repo.stamp(), deleted: 0 } as never)
      await a.recountry.startCountryJob()
    })
    expect((await get(a, id)).editionId).toBe('OL2M')
    const book = await converge(...(first === 'a' ? ([a, b] as const) : ([b, a] as const)), id)
    expect(book).toMatchObject({ editionId: 'OL2M', title: 'Duna mexicana', isbn: '9786073128094' })
  })
})

describe('emparejado con error tras sincronizar', () => {
  it('un cambio de idioma que falla se queda como error', async () => {
    const { a, b, id } = await pair()
    later(3)
    await askOriginal(a, id)
    src.match = null
    for (let i = 0; i < 3; i++) await on(a, async () => a.queue.processBook(await get(a, id)))
    expect((await get(a, id)).match!.state).toBe('error')
    const book = await converge(a, b, id)
    expect(book).toMatchObject({ language: 'original', editionId: 'OL1M', match: { state: 'error' } })
  })
})
