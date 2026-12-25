import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bneByIsbn } from '../catalog/bne'
import { CatalogError, getEditions, type OLEdition } from '../catalog/openLibrary'
import { db } from '../db/db'
import { saveSettings } from '../db/settings'
import type { Book } from '../lib/model'
import { unifySeries } from './queue'
import { canRechoose, countRechoosable, loadCountryJob, resumeCountryJob, startCountryJob } from './recountry'

vi.mock('../catalog/covers', () => ({ checkCover: async () => true }))
vi.mock('../catalog/bne', async (original) => ({ ...(await original<typeof import('../catalog/bne')>()), bneByIsbn: vi.fn() }))
vi.mock('../catalog/openLibrary', async (original) => ({ ...(await original<typeof import('../catalog/openLibrary')>()), getEditions: vi.fn() }))
vi.mock('../lib/appearance', async (original) => ({ ...(await original<typeof import('../lib/appearance')>()), applyAppearance: () => undefined }))

const editions = vi.mocked(getEditions)
const bne = vi.mocked(bneByIsbn)

/** Cada obra, con edición de España, de Argentina y de México. */
const of = (workId: string): OLEdition[] =>
  [
    ['1', '9788400000011', 'España', 100],
    ['2', '9789870000013', 'Argentina', 200],
    ['3', '9786070000015', 'México', 300],
  ].map(([n, isbn, publisher, pages]) => ({
    key: `/books/${workId.slice(0, -1)}0${n}M`,
    title: `Título de ${publisher}`,
    publishers: [String(publisher)],
    isbn_13: [String(isbn)],
    number_of_pages: Number(pages),
  }))

const book = (id: string, o: Partial<Book> = {}): Book => ({
  id,
  updatedAt: 1,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  workId: `OL${id}W`,
  editionId: `OL${id}01M`,
  title: 'Título de España',
  authors: ['A'],
  publisher: 'España',
  pages: 100,
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'search',
  series: undefined,
  enrichedAt: 5,
  genres: { ids: ['fantasy'], source: 'auto' },
  ...o,
})
const get = async (id: string) => (await db.books.get(id))!

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.clearAllMocks()
  editions.mockImplementation(async (workId) => of(workId))
  bne.mockResolvedValue(null)
  await saveSettings({ country: 'AR' })
})

describe('«También los que tengo»', () => {
  it('cambia la edición de los que puede, sin tocar lo escrito, los géneros ni el completado', async () => {
    await db.books.bulkPut([
      book('1'),
      book('2', { manualTitle: true, manualPages: true, title: 'Lo mío', pages: 42, series: 'Saga', seriesIndex: '1' }),
      book('3', { editionPinned: true }),
      book('4', { language: 'original' }),
      book('5', { workId: undefined }),
      book('6', { deleted: 1 }),
    ])
    expect(await countRechoosable()).toBe(2)
    await startCountryJob()
    expect(await get('1')).toMatchObject({ editionId: 'OL102M', publisher: 'Argentina', title: 'Título de Argentina', pages: 200, enrichedAt: 5, genres: { ids: ['fantasy'] } })
    expect(await get('2')).toMatchObject({ publisher: 'Argentina', title: 'Lo mío', pages: 42, series: 'Saga', seriesIndex: '1', isbn: '9789870000013' })
    for (const id of ['3', '4', '5']) expect((await get(id)).publisher, id).toBe('España')
    expect(editions.mock.calls.every((c) => c[1]?.background === true)).toBe(true)
    // La BNE, solo con ISBN de España.
    expect(bne).not.toHaveBeenCalled()
    expect(await loadCountryJob()).toBeNull()
  })

  it('con ISBN de España pregunta a la BNE y usa sus páginas', async () => {
    await saveSettings({ country: 'ES' })
    bne.mockResolvedValue({ title: 'Título de España', pages: 123 })
    await db.books.put(book('1', { editionId: 'OL102M', publisher: 'Argentina' }))
    await startCountryJob()
    expect(await get('1')).toMatchObject({ publisher: 'España', pages: 123 })
    expect(bne).toHaveBeenCalledWith('9788400000011', { background: true })
  })

  it('una petición cortada al cerrarse la app no cuenta como intento', async () => {
    await db.books.put(book('1'))
    for (let i = 0; i < 4; i++) editions.mockRejectedValueOnce(new CatalogError('Cancelado', 'aborted'))
    await startCountryJob()
    for (let i = 0; i < 3; i++) await resumeCountryJob()
    expect((await loadCountryJob())!.failures).toBeUndefined()
    await resumeCountryJob()
    expect((await get('1')).publisher).toBe('Argentina')
  })

  it('sin conexión se queda pendiente y luego sigue', async () => {
    await db.books.bulkPut([book('1'), book('2')])
    editions.mockRejectedValueOnce(new CatalogError('Sin conexión', 'offline'))
    await startCountryJob()
    expect((await loadCountryJob())!.pending).toEqual(['1', '2'])
    await resumeCountryJob()
    expect((await get('1')).publisher).toBe('Argentina')
    expect((await get('2')).publisher).toBe('Argentina')
    expect(await loadCountryJob()).toBeNull()
  })

  it('si se cambia de país a medias, manda el último en todos', async () => {
    await db.books.bulkPut([book('1'), book('2'), book('3')])
    editions.mockImplementation(async (workId) => {
      // Mientras se pregunta por el segundo, el usuario elige México.
      if (workId === 'OL2W') await saveSettings({ country: 'MX' })
      return of(workId)
    })
    await startCountryJob()
    for (const id of ['1', '2', '3']) expect((await get(id)).publisher, id).toBe('México')
    expect(await loadCountryJob()).toBeNull()
  })

  it('un libro que falla se reintenta hasta tres veces y no para a los demás', async () => {
    await db.books.bulkPut([book('1'), book('2')])
    editions.mockImplementation(async (workId) => {
      if (workId === 'OL1W') throw new CatalogError('500', 'server')
      return of(workId)
    })
    await startCountryJob()
    expect(editions.mock.calls.filter((c) => c[0] === 'OL1W')).toHaveLength(3)
    expect((await get('2')).publisher).toBe('Argentina')
    expect(await loadCountryJob()).toBeNull()
  })

  it('a quién se aplica', () => {
    expect(canRechoose(book('1'))).toBe(true)
    expect(canRechoose(book('1', { match: { state: 'pending' } }))).toBe(false)
  })
})

describe('al unificar la saga después de elegir (revisión independiente, 25-12-2026)', () => {
  const ed = (key: string, publisher: string, isbn: string, o: Partial<OLEdition> = {}): OLEdition => ({
    key: `/books/${key}`,
    title: 'Principito',
    publishers: [publisher],
    isbn_13: [isbn],
    covers: [1],
    languages: [{ key: '/languages/spa' }],
    ...o,
  })
  // Del primer tomo gana «Uno» (trae páginas); la saga se unifica en «Dos», la única del segundo.
  const saga = (workId: string): OLEdition[] =>
    workId === 'OL1W'
      ? [ed('OL11M', 'Uno', '9788400000011', { number_of_pages: 100 }), ed('OL12M', 'Dos', '9788400000028')]
      : [ed('OL22M', 'Dos', '9788400000035')]
  const volumes = () =>
    db.books.bulkPut(
      ['1', '2'].map((id) =>
        book(id, { editionId: 'OL9M', publisher: 'Otra', pages: 999, series: 'Saga', seriesIndex: id, match: { state: 'matched' } }),
      ),
    )
  const records: Record<string, { title: string; pages?: number }> = {
    '9788400000011': { title: 'El principito (de Uno)', pages: 111 },
    '9788400000028': { title: 'El principito' },
    '9788400000035': { title: 'El principito', pages: 96 },
  }

  beforeEach(async () => {
    await saveSettings({ country: 'ES' })
    editions.mockImplementation(async (workId) => saga(workId))
    bne.mockImplementation(async (isbn) => records[isbn] ?? null)
    await volumes()
  })

  it('la BNE se pregunta por la edición final, y no quedan las páginas de otra', async () => {
    await startCountryJob()
    const first = await get('1')
    expect(first).toMatchObject({ publisher: 'Dos', isbn: '9788400000028', title: 'El principito', enrichedAt: 5 })
    expect(first.pages).toBeUndefined()
    expect(await get('2')).toMatchObject({ publisher: 'Dos', title: 'El principito', pages: 96 })
    expect(bne.mock.calls.map((c) => c[0])).not.toContain('9788400000011')
    expect(await loadCountryJob()).toBeNull()
  })

  it('un fallo de la BNE es un intento fallido: se vuelve a preguntar', async () => {
    bne.mockRejectedValueOnce(new CatalogError('500', 'server'))
    await startCountryJob()
    expect(bne.mock.calls.filter((c) => c[0] === '9788400000028')).toHaveLength(2)
    expect((await get('1')).title).toBe('El principito')
  })

  it('si la BNE no responde nunca, a las tres se deja con los datos de su edición', async () => {
    bne.mockRejectedValue(new CatalogError('500', 'server'))
    await startCountryJob()
    expect(bne.mock.calls.filter((c) => c[0] === '9788400000028')).toHaveLength(3)
    expect((await get('1')).pages).toBeUndefined()
    expect(await loadCountryJob()).toBeNull()
  })

  it('en la cola de emparejamiento, el que cambia de edición queda por completar (y preguntar a la BNE)', async () => {
    await db.books.bulkPut([book('1', { editionId: 'OL11M', publisher: 'Uno', pages: 100, series: 'Saga', match: { state: 'matched' } }), book('2', { editionId: 'OL22M', publisher: 'Dos', series: 'Saga', match: { state: 'matched' } })])
    await unifySeries(new Set(['saga']))
    const first = await get('1')
    expect(first).toMatchObject({ publisher: 'Dos', isbn: '9788400000028' })
    expect(first.pages).toBeUndefined()
    expect(first.enrichedAt).toBeUndefined()
    // El que no cambia sigue completado.
    expect((await get('2')).enrichedAt).toBe(5)
  })
})

describe('un tomo que falla siempre (segunda revisión, 25-12-2026)', () => {
  const volumes = () =>
    db.books.bulkPut(['1', '2', '3'].map((id) => book(id, { editionId: 'OL9M', series: 'S', match: { state: 'matched' } })))

  it('no deja el trabajo atascado: los demás tomos cambian y termina', async () => {
    await volumes()
    editions.mockImplementation(async (workId) => {
      if (workId === 'OL2W') throw new CatalogError('500', 'server')
      return of(workId)
    })
    await startCountryJob()
    expect(await loadCountryJob()).toBeNull()
    for (const id of ['1', '3']) expect((await get(id)).publisher, id).toBe('Argentina')
  })

  it('una saga cambiada a mano mientras se unifica no cambia de edición por la de antes', async () => {
    const of2 = (workId: string) => of(workId).map((e) => ({ ...e, publishers: ['Uno'], isbn_13: undefined, languages: [{ key: '/languages/spa' }] }))
    await db.books.bulkPut(['1', '2'].map((id) => book(id, { editionId: 'OL9M', publisher: 'Otra', series: 'S', match: { state: 'matched' } })))
    editions.mockImplementation(async (workId) => {
      if (workId === 'OL2W') await db.books.update('1', { series: 'Otra saga' })
      return of2(workId)
    })
    await unifySeries(new Set(['s']))
    expect((await get('1')).editionId).toBe('OL9M')
    expect((await get('2')).publisher).toBe('Uno')
  })
})
