import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import type { Book } from '../lib/model'
import { bneByIsbn } from './bne'
import { enrichBook, enrichment, previewGenres, restoreAutoGenres, wikidataForWork } from './enrich'
import { getAuthor, getEditions, getWork, type OLEdition } from './openLibrary'
import { findWikidata, latinAuthorNames, wikidataForWorks, wikidataGenres, type WikidataInfo } from './wikidata'

// Ninguna fuente de verdad: Wikidata, la BNE y Open Library simuladas.
vi.mock('./wikidata', () => ({
  findWikidata: vi.fn(),
  latinAuthorNames: vi.fn(async () => new Map()),
  wikidataForWorks: vi.fn(async () => new Map()),
  wikidataGenres: vi.fn(async (items: string[]) => new Map(items.map((q) => [q, []]))),
}))
vi.mock('./bne', async (importOriginal) => ({ ...(await importOriginal<typeof import('./bne')>()), bneByIsbn: vi.fn() }))
vi.mock('./openLibrary', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./openLibrary')>()),
  getWork: vi.fn(),
  getAuthor: vi.fn(),
  getEditions: vi.fn(),
}))

const wd = vi.mocked(findWikidata)
const bne = vi.mocked(bneByIsbn)
const work = vi.mocked(getWork)
const author = vi.mocked(getAuthor)
const editions = vi.mocked(getEditions)
/** Ediciones de Open Library con su campo «series». */
const eds = (...series: string[]): OLEdition[] => series.map((s, i) => ({ key: `/books/OL${i}M`, series: [s] }))

const book = (o: Partial<Book> = {}): Book => ({
  id: 'b1',
  updatedAt: 1,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  workId: 'OL1W',
  editionId: 'OL11M',
  title: 'Imperio final',
  authors: ['Brandon Sanderson'],
  isbn: '9788466658898',
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'goodreads',
  match: { state: 'matched', sourceTitle: 'El imperio final (Nacidos de la bruma, #1)' },
  ...o,
})
const info = (o: Partial<WikidataInfo> = {}): WikidataInfo => ({
  item: 'Q2778373',
  countries: ['Estados Unidos'],
  ...o,
})

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.clearAllMocks()
  wd.mockResolvedValue(null)
  bne.mockResolvedValue(null)
  work.mockResolvedValue({ key: '/works/OL1W', title: 'The Final Empire', authors: [{ author: { key: '/authors/OL1A' } }] })
  author.mockResolvedValue({ name: 'Brandon Sanderson', remote_ids: { wikidata: 'Q370827' } })
  editions.mockResolvedValue([])
  vi.mocked(latinAuthorNames).mockResolvedValue(new Map())
})

describe('la obra en Wikidata', () => {
  it('se busca con los ids de Wikidata de sus autores y con sus títulos', async () => {
    wd.mockResolvedValue(info())
    expect(await wikidataForWork('OL1W', ['El imperio final'])).toEqual(info())
    expect(wd).toHaveBeenCalledWith(
      'OL1W',
      ['Q370827'],
      ['El imperio final', 'The Final Empire'],
      expect.objectContaining({ persist: true }),
      false,
    )
  })

  it('un autor que falla no impide buscar la obra; si no sale, es un fallo (se reintentará), no «no está»', async () => {
    author.mockRejectedValue(new Error('500'))
    wd.mockResolvedValue(info())
    expect(await wikidataForWork('OL1W', [])).toEqual(info())
    expect(wd).toHaveBeenCalledWith('OL1W', [], ['The Final Empire'], expect.anything(), false)
    wd.mockResolvedValue(null)
    await expect(wikidataForWork('OL1W', [])).rejects.toThrow(/autor/)
    // Sin enlace directo y sin ningún id de autor por el fallo: tampoco es «no está».
    await expect(wikidataForWork('OL1W', [], {}, true)).rejects.toThrow(/autor/)
    const { failed } = await enrichment(book())
    expect(failed).toBe(true)
  })

  it('si Open Library falla con la obra, el libro queda pendiente (no completado sin Wikidata)', async () => {
    work.mockRejectedValue(new Error('503'))
    const { failed } = await enrichment(book(), {}, new Map())
    expect(failed).toBe(true)
    expect(wd).not.toHaveBeenCalled()
  })
})

describe('lo que aportan las fuentes', () => {
  it('la BNE pone su título (si encaja), sus páginas, y el año y la editorial solo si faltan', async () => {
    bne.mockResolvedValue({ title: 'El imperio final', pages: 688, year: 2008, publisher: 'Ediciones B' })
    const { patch, failed } = await enrichment(book({ year: 2016 }))
    expect(patch).toEqual({ title: 'El imperio final', pages: 688, publisher: 'Ediciones B', genres: { ids: [], source: 'auto' } })
    expect(failed).toBe(false)
    // Solo se envía el ISBN.
    expect(bne).toHaveBeenCalledWith('9788466658898', {})
  })

  it('si el título de la BNE no encaja (ISBN de otro libro), no se usa', async () => {
    bne.mockResolvedValue({ title: 'Casa', pages: 200 })
    const { patch } = await enrichment(book())
    expect(patch.title).toBeUndefined()
    expect(patch.pages).toBe(200)
  })

  it('el título de la BNE vale si encaja con el título de la obra guardada', async () => {
    await db.works.put({ id: 'OL1W', title: 'Mistborn: The Final Empire', authors: [], authorKeys: [], fetchedAt: 1 })
    bne.mockResolvedValue({ title: 'Mistborn' })
    const { patch } = await enrichment(book({ match: undefined }))
    expect(patch.title).toBe('Mistborn')
  })

  it('a la BNE solo se le pregunta por ISBN de España', async () => {
    await enrichment(book({ isbn: '9780765311788' }))
    await enrichment(book({ isbn: undefined }))
    expect(bne).not.toHaveBeenCalled()
  })

  it('sin obra, no se pregunta a Wikidata', async () => {
    await enrichment(book({ workId: undefined }))
    expect(wd).not.toHaveBeenCalled()
  })

  it('los países de Wikidata siempre sustituyen a los anteriores, aunque vengan vacíos', async () => {
    wd.mockResolvedValue(info({ countries: [] }))
    const { patch } = await enrichment(book({ countries: ['Estado Libre Irlandés'] }))
    expect(patch.countries).toEqual([])
  })

  it('la saga que escribió el usuario no se toca', async () => {
    wd.mockResolvedValue(info({ series: { item: 'Q1', name: 'Nacidos de la bruma', spanish: true, index: '1' } }))
    const { patch } = await enrichment(book({ series: 'Mistborn', seriesSource: 'manual' }))
    expect(patch.series).toBeUndefined()
    expect(patch.seriesSource).toBeUndefined()
  })

  it('la saga de Wikidata en español sustituye a la de Goodreads', async () => {
    wd.mockResolvedValue(info({ series: { item: 'Q1', name: 'Nacidos de la bruma', spanish: true, index: '1' } }))
    const { patch } = await enrichment(book({ series: 'Mistborn', seriesIndex: '1', seriesSource: 'goodreads' }))
    expect(patch).toMatchObject({ series: 'Nacidos de la bruma', seriesIndex: '1', seriesSource: 'wikidata' })
  })

  it('la saga solo en inglés no sustituye a la de Goodreads, pero vale si no había', async () => {
    wd.mockResolvedValue(info({ series: { item: 'Q1', name: 'Mistborn', spanish: false } }))
    expect((await enrichment(book({ series: 'Nacidos de la bruma', seriesSource: 'goodreads' }))).patch.series).toBeUndefined()
    const { patch } = await enrichment(book({ seriesIndex: '3' }))
    // Sin número en Wikidata, se queda el que había.
    expect(patch).toMatchObject({ series: 'Mistborn', seriesIndex: '3', seriesSource: 'wikidata' })
  })

  it('sin edición en el catálogo, el título en español de la obra sustituye al de Goodreads', async () => {
    wd.mockResolvedValue(info({ titleEs: 'El imperio final' }))
    expect((await enrichment(book({ editionId: undefined }))).patch.title).toBe('El imperio final')
    // Con edición, o leído en el idioma original, no.
    expect((await enrichment(book())).patch.title).toBeUndefined()
    expect((await enrichment(book({ editionId: undefined, language: 'original' }))).patch.title).toBeUndefined()
  })

  it('un fallo de red no es «no está»: se marca para volver a intentarlo, y lo demás se aprovecha', async () => {
    bne.mockRejectedValue(new Error('sin red'))
    wd.mockResolvedValue(info({ countries: ['España'] }))
    const { patch, failed } = await enrichment(book())
    expect(failed).toBe(true)
    expect(patch).toEqual({ countries: ['España'] })
  })
})

describe('completar y guardar', () => {
  it('guarda lo nuevo, marca la fecha y guarda los datos de Wikidata en la obra', async () => {
    await db.books.put(book())
    wd.mockResolvedValue(info({ titleEs: 'El imperio final', wikipediaEs: 'El imperio final' }))
    bne.mockResolvedValue({ title: 'El imperio final', pages: 688 })
    expect(await enrichBook('b1')).toBe(true)
    const saved = (await db.books.get('b1'))!
    expect(saved).toMatchObject({ title: 'El imperio final', pages: 688, countries: ['Estados Unidos'] })
    expect(saved.enrichedAt).toBeGreaterThan(0)
    expect(saved.updatedAt).toBeGreaterThan(1)
    // La obra no estaba guardada: se pide a Open Library.
    expect(await db.works.get('OL1W')).toMatchObject({
      title: 'The Final Empire',
      wikidataId: 'Q2778373',
      titleEs: 'El imperio final',
      wikipediaEs: 'El imperio final',
    })
  })

  it('si no aporta nada nuevo, devuelve false pero marca que ya se completó', async () => {
    await db.books.put(book({ countries: ['Estados Unidos'], genres: { ids: [], source: 'auto' } }))
    wd.mockResolvedValue(info())
    expect(await enrichBook('b1')).toBe(false)
    expect((await db.books.get('b1'))!.enrichedAt).toBeGreaterThan(0)
  })

  it('si falló una fuente, no marca la fecha (se volverá a intentar)', async () => {
    await db.books.put(book({ enrichedAt: 5 }))
    wd.mockRejectedValue(new Error('sin red'))
    await enrichBook('b1')
    expect((await db.books.get('b1'))!.enrichedAt).toBe(5)
  })

  it('si mientras tanto cambió la edición, descarta el resultado', async () => {
    await db.books.put(book())
    bne.mockImplementation(async () => {
      await db.books.update('b1', { editionId: 'OL99M', title: 'Otra edición' })
      return { title: 'El imperio final', pages: 688 }
    })
    expect(await enrichBook('b1')).toBe(false)
    const saved = (await db.books.get('b1'))!
    expect(saved).toMatchObject({ editionId: 'OL99M', title: 'Otra edición' })
    expect(saved.pages).toBeUndefined()
    expect(saved.enrichedAt).toBeUndefined()
  })

  it('conserva lo que el usuario cambió mientras tanto en otros campos', async () => {
    await db.books.put(book())
    bne.mockImplementation(async () => {
      await db.books.update('b1', { rating: 9 })
      return { title: 'El imperio final', pages: 688 }
    })
    expect(await enrichBook('b1')).toBe(true)
    expect(await db.books.get('b1')).toMatchObject({ rating: 9, pages: 688 })
  })

  it('un libro borrado o inexistente no se completa', async () => {
    await db.books.put(book({ deleted: 1 }))
    expect(await enrichBook('b1')).toBe(false)
    expect(await enrichBook('nada')).toBe(false)
    expect(wd).not.toHaveBeenCalled()
  })
})

describe('autores en otro alfabeto', () => {
  it('se romanizan con los de su obra (sin traducir); los latinos no se tocan', async () => {
    author.mockResolvedValue({ name: 'Фёдор Достоевский', personal_name: 'Fyodor Mikhaylovich Dostoyevsky' })
    vi.mocked(latinAuthorNames).mockResolvedValue(new Map([['OL1A', 'Fyodor Dostoyevsky']]))
    const { patch } = await enrichment(book({ authors: ['Фёдор Достоевский', 'Juan López-Morillas'] }))
    expect(patch.authors).toEqual(['Fyodor Dostoyevsky', 'Juan López-Morillas'])
    // Sin nada que romanizar, ni se pregunta.
    vi.mocked(latinAuthorNames).mockClear()
    expect((await enrichment(book())).patch.authors).toBeUndefined()
    expect(latinAuthorNames).not.toHaveBeenCalled()
  })

  it('si no hay nombre romanizado, se quedan como estaban', async () => {
    author.mockResolvedValue({ name: 'Фёдор Достоевский' })
    const { patch } = await enrichment(book({ authors: ['Фёдор Достоевский'] }))
    expect(patch.authors).toBeUndefined()
  })
})

describe('con lo ya traído de Wikidata para varias obras (la cola)', () => {
  it('si la obra está, no se vuelve a preguntar; si no, solo por autor y título', async () => {
    const known = new Map([['OL1W', info({ series: { item: 'Q1', name: 'Nacidos de la bruma', spanish: true, index: '1' } })]])
    const { patch } = await enrichment(book(), {}, known)
    expect(patch).toMatchObject({ series: 'Nacidos de la bruma', seriesIndex: '1' })
    expect(wd).not.toHaveBeenCalled()
    await enrichment(book({ workId: 'OL2W' }), {}, known)
    expect(wd).toHaveBeenCalledTimes(1)
    expect(wd.mock.calls[0]![4]).toBe(true)
  })
})

describe('si romanizar falla', () => {
  it('el libro queda pendiente (no se da por completado con el nombre en cirílico)', async () => {
    author.mockResolvedValue({ name: 'Фёдор Достоевский' })
    vi.mocked(latinAuthorNames).mockRejectedValue(new Error('Wikidata respondió 403'))
    const { patch, failed } = await enrichment(book({ authors: ['Фёдор Достоевский'] }))
    expect(failed).toBe(true)
    expect(patch.authors).toBeUndefined()
  })
})

describe('reloj del dispositivo atrasado', () => {
  it('lo completado no queda antes de las fechas de corte (no se repasa en cada apertura)', async () => {
    const { needsEnrichment, ENRICH_FIX, AUTHORS_FIX } = await import('./enrichState')
    await db.books.put(book())
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    try {
      await enrichBook('b1')
    } finally {
      vi.useRealTimers()
    }
    const saved = (await db.books.get('b1'))!
    expect(saved.enrichedAt).toBeGreaterThan(Math.max(ENRICH_FIX, AUTHORS_FIX))
    expect(needsEnrichment(saved)).toBe(false)
  })
})

describe('una obra ya buscada que no está en Wikidata', () => {
  it('no se vuelve a preguntar por ella al completar el libro', async () => {
    const { patch, failed } = await enrichment(book(), {}, new Map([['OL1W', null]]))
    expect(wd).not.toHaveBeenCalled()
    expect(failed).toBe(false)
    expect(patch.series).toBeUndefined()
  })
})

describe('la saga de Open Library, de respaldo (decidido con el usuario el 24-12-2026)', () => {
  it('si Wikidata no tiene la obra, vale la saga que repiten dos ediciones', async () => {
    editions.mockResolvedValue(eds('Empire of the Vampire #1', 'Empire of the Vampire, #1'))
    const { patch } = await enrichment(book({ match: { state: 'matched' } }))
    expect(patch).toMatchObject({ series: 'Empire of the Vampire', seriesIndex: '1', seriesSource: 'openlibrary' })
    // Las ediciones salen de lo guardado al emparejar (con persist), solo la primera página.
    expect(editions).toHaveBeenCalledWith('OL1W', expect.objectContaining({ persist: true, max: 200 }))
  })

  it('también si Wikidata tiene la obra pero no su saga', async () => {
    wd.mockResolvedValue(info())
    editions.mockResolvedValue(eds('Twilight -- bk. 2', 'Twilight #2'))
    expect((await enrichment(book())).patch).toMatchObject({ series: 'Twilight', seriesIndex: '2', seriesSource: 'openlibrary' })
  })

  it('Wikidata manda: con su saga, ni se miran las ediciones', async () => {
    wd.mockResolvedValue(info({ series: { item: 'Q1', name: 'Nacidos de la bruma', spanish: true, index: '1' } }))
    editions.mockResolvedValue(eds('Mistborn #1', 'Mistborn #1'))
    expect((await enrichment(book())).patch).toMatchObject({ series: 'Nacidos de la bruma', seriesSource: 'wikidata' })
    expect(editions).not.toHaveBeenCalled()
  })

  it('la de Goodreads o la del usuario no se tocan', async () => {
    editions.mockResolvedValue(eds('Mistborn #1', 'Mistborn #1'))
    expect((await enrichment(book({ series: 'Nacidos de la bruma', seriesIndex: '1', seriesSource: 'goodreads' }))).patch.series).toBeUndefined()
    expect((await enrichment(book({ series: 'Mi saga', seriesSource: 'manual' }))).patch.series).toBeUndefined()
    expect(editions).not.toHaveBeenCalled()
  })

  it('si Wikidata no respondió, no se usa (se espera a otra pasada: Wikidata primero)', async () => {
    wd.mockRejectedValue(new Error('red'))
    editions.mockResolvedValue(eds('Twilight #2', 'Twilight #2'))
    const { patch, failed } = await enrichment(book())
    expect(failed).toBe(true)
    expect(patch.series).toBeUndefined()
  })

  it('una saga de Open Library la sustituye después la de Wikidata, aunque esté solo en inglés', async () => {
    wd.mockResolvedValue(info({ series: { item: 'Q1', name: 'The Twilight Saga', spanish: false, index: '2' } }))
    const { patch } = await enrichment(book({ series: 'Twilight', seriesIndex: '2', seriesSource: 'openlibrary' }))
    expect(patch).toMatchObject({ series: 'The Twilight Saga', seriesSource: 'wikidata' })
  })

  it('el número que falta en Wikidata, solo si Open Library nombra la misma saga (en cualquier idioma)', async () => {
    const otori = { item: 'Q1', name: 'Leyendas de los Otori', spanish: true, labels: ['Leyendas de los Otori', 'Tales of the Otori'] }
    wd.mockResolvedValue(info({ series: otori }))
    editions.mockResolvedValue(eds('Tales of the Otori, #2', 'Tales of the Otori #2'))
    expect((await enrichment(book())).patch).toMatchObject({ series: 'Leyendas de los Otori', seriesIndex: '2', seriesSource: 'wikidata' })
    // Otra saga (Wikidata dice Cosmere; Open Library, Mistborn): su número no vale.
    wd.mockResolvedValue(info({ series: { item: 'Q2', name: 'Cosmere', spanish: true, labels: ['Cosmere'] } }))
    editions.mockResolvedValue(eds('Mistborn #1', 'Mistborn #1'))
    const { patch } = await enrichment(book())
    expect(patch).toMatchObject({ series: 'Cosmere', seriesSource: 'wikidata' })
    expect(patch.seriesIndex).toBeUndefined()
  })

  it('si las ediciones fallan, se sigue sin saga y sin marcar fallo (es solo un respaldo)', async () => {
    editions.mockRejectedValue(new Error('red'))
    const { patch, failed } = await enrichment(book())
    expect(failed).toBe(false)
    expect(patch.series).toBeUndefined()
  })

  it('el número de una saga de Open Library no pasa a otra saga de Wikidata («Mistborn · 1» no es «Cosmere · 1»)', async () => {
    wd.mockResolvedValue(info({ series: { item: 'Q2', name: 'Cosmere', spanish: true, labels: ['Cosmere'] } }))
    const { patch } = await enrichment(book({ series: 'Mistborn', seriesIndex: '1', seriesSource: 'openlibrary' }))
    expect(patch).toMatchObject({ series: 'Cosmere', seriesSource: 'wikidata' })
    expect('seriesIndex' in patch && patch.seriesIndex === undefined).toBe(true)
    // Si es la misma saga con otro nombre, el número se queda.
    wd.mockResolvedValue(info({ series: { item: 'Q3', name: 'Crepúsculo', spanish: true, labels: ['Crepúsculo', 'The Twilight Saga'] } }))
    expect((await enrichment(book({ series: 'Twilight', seriesIndex: '2', seriesSource: 'openlibrary' }))).patch).toMatchObject({
      series: 'Crepúsculo',
      seriesIndex: '2',
    })
  })
})

describe('lo escrito a mano', () => {
  it('completar no cambia esos campos (la BNE), tampoco si se escriben mientras se pregunta', async () => {
    bne.mockResolvedValue({ title: 'El imperio final', pages: 999, publisher: 'Ediciones B', year: 2008 })
    await db.books.put(book({ manualTitle: true, manualPages: true, pages: 111 }))
    await enrichBook('b1')
    expect(await db.books.get('b1')).toMatchObject({ title: 'Imperio final', pages: 111, publisher: 'Ediciones B' })
    await db.books.put(book({ pages: 111 }))
    bne.mockImplementation(async () => {
      await db.books.update('b1', { pages: 222, manualPages: true })
      return { title: 'El imperio final', pages: 999 }
    })
    await enrichBook('b1')
    expect(await db.books.get('b1')).toMatchObject({ title: 'El imperio final', pages: 222 })
  })
})

describe('géneros al completar', () => {
  const genresQuery = vi.mocked(wikidataGenres)
  const withGenres = (...labels: string[]) => genresQuery.mockImplementation(async (items) => new Map(items.map((q) => [q, labels])))
  beforeEach(() => {
    wd.mockResolvedValue(info())
    genresQuery.mockImplementation(async (items) => new Map(items.map((q) => [q, []])))
  })
  const saved = async () => (await db.books.get('b1'))!

  it('junta Wikidata, la BNE (si el título encaja) y los temas de Open Library', async () => {
    withGenres('literatura fantástica')
    bne.mockResolvedValue({ title: 'El imperio final', genres: ['Novelas de aventuras'] })
    work.mockResolvedValue({ key: '/works/OL1W', title: 'The Final Empire', subjects: ['Young adult fiction', 'Juvenile fiction'] })
    await db.books.put(book())
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: ['fantasy', 'adventure', 'youngAdult'], source: 'auto' })
    // La consulta del género, una y con el elemento de la obra.
    expect(genresQuery.mock.calls.map((c) => c[0])).toEqual([['Q2778373']])
  })

  it('los de la BNE no valen si su título es de otro libro', async () => {
    bne.mockResolvedValue({ title: 'Casa', genres: ['Novelas de terror'] })
    await db.books.put(book())
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: [], source: 'auto' })
  })

  it('si falla el género de Wikidata se guardan los de las demás y el libro queda pendiente', async () => {
    withGenres()
    work.mockResolvedValue({ key: '/works/OL1W', title: 'The Final Empire', subjects: ['Fantasy', 'Fantasy fiction'] })
    genresQuery.mockRejectedValue(new Error('403'))
    await db.books.put(book())
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: ['fantasy'], source: 'auto' })
    expect((await saved()).enrichedAt).toBeUndefined()
    // Y se apunta el intento: la cola no vuelve a preguntar hasta dentro de un día.
    expect(Object.keys((await db.meta.get('enrichTried'))!.value as object)).toHaveLength(1)
  })

  it('igual si falla la BNE o la ficha de la obra; vacío con una fuente caída no se guarda', async () => {
    bne.mockRejectedValueOnce(new Error('500'))
    await db.books.put(book())
    await enrichBook('b1')
    expect((await saved()).genres).toBeUndefined()
    work.mockRejectedValue(new Error('503'))
    await enrichBook('b1')
    expect((await saved()).genres).toBeUndefined()
    expect((await saved()).enrichedAt).toBeUndefined()
  })

  it('un libro sin géneros por un fallo no hereda el de la saga; unos parciales no quitan los que había', async () => {
    work.mockResolvedValue({ key: '/works/OL1W', title: 'The Final Empire' })
    for (const id of ['b2', 'b3']) await db.books.put({ ...book({ series: 'Saga', genres: { ids: ['scifi'], source: 'auto' } }), id, workId: undefined })
    bne.mockRejectedValue(new Error('500'))
    await db.books.put(book({ series: 'Saga' }))
    await enrichBook('b1')
    expect((await saved()).genres).toBeUndefined()

    work.mockResolvedValue({ key: '/works/OL1W', title: 'The Final Empire', subjects: ['Fantasy', 'Fantasy fiction'] })
    await db.books.put(book({ genres: { ids: ['fantasy', 'youngAdult'], source: 'auto' } }))
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: ['fantasy', 'youngAdult'], source: 'auto' })
  })

  it('los puestos a mano no se tocan, ni si se ponen mientras se pregunta', async () => {
    await db.books.put(book({ genres: { ids: ['horror'], source: 'manual' } }))
    withGenres('literatura fantástica')
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: ['horror'], source: 'manual' })
    expect(genresQuery).not.toHaveBeenCalled()

    await db.books.put(book())
    genresQuery.mockImplementation(async (items) => {
      await db.books.update('b1', { genres: { ids: ['humor'], source: 'manual' } })
      return new Map(items.map((q) => [q, ['literatura fantástica']]))
    })
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: ['humor'], source: 'manual' })
  })

  it('un libro ya completado antes (repaso de autores o países) no pide géneros', async () => {
    withGenres('literatura fantástica')
    await db.books.put(book({ enrichedAt: 1 }))
    await enrichBook('b1')
    expect((await saved()).genres).toBeUndefined()
    expect(genresQuery).not.toHaveBeenCalled()
  })

  it('sin nada en las fuentes, hereda el principal de la saga si dos tomos coinciden, también los completados antes que ellos', async () => {
    const tome = (id: string, ids: ('fantasy' | 'scifi')[]) =>
      book({ id, workId: `OL${id}W`, series: 'Otori', genres: { ids, source: 'auto' }, enrichedAt: 1 })
    await db.books.bulkPut([tome('t1', ['fantasy']), tome('t2', ['scifi']), tome('vacio', []), book({ series: 'Otori' })])
    await enrichBook('b1')
    // Solo uno de cada: no coinciden.
    expect((await saved()).genres).toEqual({ ids: [], source: 'auto' })
    await db.books.put(tome('t3', ['fantasy']))
    await db.books.put(book({ series: 'Otori' }))
    await enrichBook('b1')
    expect((await saved()).genres).toEqual({ ids: ['fantasy'], source: 'auto' })
    expect((await db.books.get('vacio'))!.genres).toEqual({ ids: ['fantasy'], source: 'auto' })
  })

  it('«Volver a los automáticos» busca solo los géneros', async () => {
    withGenres('literatura fantástica')
    bne.mockResolvedValue({ title: 'El imperio final', pages: 999 })
    vi.mocked(wikidataForWorks).mockResolvedValue(new Map([['OL1W', info()]]))
    await db.books.put(book({ genres: { ids: ['horror'], source: 'manual' }, pages: 672, enrichedAt: 1 }))
    expect(await restoreAutoGenres('b1')).not.toBeNull()
    expect(await saved()).toMatchObject({ genres: { ids: ['fantasy'], source: 'auto' }, pages: 672, title: 'Imperio final', enrichedAt: 1 })
  })

  it('«Volver a los automáticos» usa las fuentes que respondan y deja el libro pendiente', async () => {
    vi.mocked(wikidataForWorks).mockRejectedValue(new Error('403'))
    work.mockResolvedValue({ key: '/works/OL1W', title: 'The Final Empire', subjects: ['Fantasy', 'Fantasy fiction'] })
    await db.books.put(book({ genres: { ids: ['horror'], source: 'manual' }, enrichedAt: 1 }))
    expect(await restoreAutoGenres('b1')).not.toBeNull()
    expect((await saved()).genres).toEqual({ ids: ['fantasy'], source: 'auto' })
    expect((await saved()).enrichedAt).toBeUndefined()
  })

  it('«Volver a los automáticos» solo falla, sin cambiar nada, si no responde ninguna fuente', async () => {
    vi.mocked(wikidataForWorks).mockRejectedValue(new Error('403'))
    work.mockRejectedValue(new Error('503'))
    bne.mockRejectedValue(new Error('500'))
    await db.books.put(book({ genres: { ids: ['horror'], source: 'manual' }, enrichedAt: 1 }))
    await expect(restoreAutoGenres('b1')).rejects.toThrow('503')
    expect(await saved()).toMatchObject({ genres: { ids: ['horror'], source: 'manual' }, enrichedAt: 1 })
  })
})

describe('géneros antes de añadir (ficha previa de Buscar)', () => {
  const of = { titles: ['Viento y verdad', 'Wind and Truth'], item: 'Q1', isbn: '9788419260543', subjects: ['series:Stormlight Archive'] }

  it('usa la BNE cuando las demás no dicen nada', async () => {
    bne.mockResolvedValue({ title: 'Viento y verdad', genres: ['Novelas fantásticas', 'Novelas de acción y aventuras'] })
    expect(await previewGenres(of)).toEqual(['fantasy', 'adventure'])
  })

  it('con Wikidata rechazando al navegador, valen las demás', async () => {
    vi.mocked(wikidataGenres).mockRejectedValueOnce(new Error('403'))
    bne.mockResolvedValue({ title: 'Viento y verdad', genres: ['Novelas fantásticas'] })
    expect(await previewGenres(of)).toEqual(['fantasy'])
  })

  it('no usa los de un ISBN que en la BNE es de otro libro', async () => {
    bne.mockResolvedValue({ title: 'Casa', genres: ['Novelas de terror'] })
    expect(await previewGenres(of)).toEqual([])
  })
})
