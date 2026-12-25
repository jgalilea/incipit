/**
 * La cola de completar, lo más despacio posible con Wikidata (pedido por el
 * usuario el 24-12-2026): de 20 en 20 con una consulta para todos, un libro
 * detrás de otro, y se para si Wikidata no responde.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import type { Book } from '../lib/model'
import { authorQidsOf, enrichBook } from './enrich'
import { getEnrichPending, subscribeEnrichPending } from './enrichProgress'
import { queueTiming, RETRY_AFTER, startEnrichment } from './enrichQueue'
import { wikidataByAuthors, wikidataForWorks, wikidataGenres } from './wikidata'

vi.mock('./enrich', () => ({
  enrichBook: vi.fn(async (id: string) => (await db.books.update(id, { enrichedAt: Date.now() }), true)),
  authorQidsOf: vi.fn(async (workId: string) => ({ qids: [`Q${workId.slice(2, -1)}`], title: 'Obra', complete: true })),
}))
const rejected = vi.hoisted(() => ({ now: false }))
vi.mock('./wikidata', () => ({
  WORKS_PER_QUERY: 20,
  wikidataForWorks: vi.fn(async () => new Map()),
  wikidataGenres: vi.fn(async (items: string[]) => new Map(items.map((q) => [q, []]))),
  wikidataByAuthors: vi.fn(async (works: { workId: string }[]) => new Map(works.map((w) => [w.workId, null]))),
  wikidataRejected: () => rejected.now,
}))

const batch = vi.mocked(wikidataForWorks)
const byAuthors = vi.mocked(wikidataByAuthors)
const enrich = vi.mocked(enrichBook)
const qidsOf = vi.mocked(authorQidsOf)
const genres = vi.mocked(wikidataGenres)

const book = (i: number): Book =>
  ({
    id: `b${String(i).padStart(2, '0')}`,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title: `Libro ${i}`,
    authors: ['Autora'],
    status: 'toRead',
    rating: 0,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'goodreads',
    workId: `OL${i}W`,
    match: { state: 'matched' },
  }) as Book

beforeEach(async () => {
  await db.delete()
  await db.open()
  vi.clearAllMocks()
  // Lo que cada prueba cambia de las simulaciones no pasa a la siguiente.
  enrich.mockImplementation(async (id: string) => (await db.books.update(id, { enrichedAt: Date.now() }), true))
  batch.mockImplementation(async () => new Map())
  qidsOf.mockImplementation(async (workId: string) => ({ qids: [`Q${workId.slice(2, -1)}`], title: 'Obra', complete: true }))
  byAuthors.mockImplementation(async (works: { workId: string }[]) => new Map(works.map((w) => [w.workId, null])))
  genres.mockImplementation(async (items: string[]) => new Map(items.map((q) => [q, []])))
  rejected.now = false
  queueTiming.pauseMs = 0
  await db.books.bulkPut(Array.from({ length: 45 }, (_, i) => book(i + 1)))
})

describe('cola de completar', () => {
  it('de 20 en 20: una consulta a Wikidata por tanda, y cada libro con lo que trajo', async () => {
    const seen: number[] = []
    const off = subscribeEnrichPending(() => seen.push(getEnrichPending()))
    await startEnrichment()
    off()
    expect(batch).toHaveBeenCalledTimes(3)
    expect(batch.mock.calls.map((c) => c[0].length)).toEqual([20, 20, 5])
    expect(batch.mock.calls.every((c) => c[1]?.background === true)).toBe(true)
    expect(enrich).toHaveBeenCalledTimes(45)
    expect(enrich.mock.calls.every((c) => c[1]?.background === true && c[2] instanceof Map)).toBe(true)
    // Un libro detrás de otro, y el aviso de la Biblioteca baja hasta 0.
    expect(seen[0]).toBe(45)
    expect(seen.at(-1)).toBe(0)
    expect(seen).toEqual([...seen].sort((a, b) => b - a))
  })

  it('si Wikidata no responde, la pasada se para (sin insistir) y los libros siguen pendientes', async () => {
    batch.mockResolvedValueOnce(new Map()).mockRejectedValueOnce(new Error('Wikidata respondió 403'))
    await startEnrichment()
    expect(batch).toHaveBeenCalledTimes(2)
    expect(enrich).toHaveBeenCalledTimes(20)
    expect(getEnrichPending()).toBe(0)
    expect((await db.books.toArray()).filter((b) => !b.enrichedAt)).toHaveLength(25)
  })

  it('si Wikidata rechaza al navegador a mitad de pasada, se para; si ya lo había rechazado, ni empieza', async () => {
    enrich.mockImplementation(async () => {
      if (enrich.mock.calls.length === 3) rejected.now = true
      return false
    })
    await startEnrichment()
    expect(enrich).toHaveBeenCalledTimes(3)
    vi.clearAllMocks()
    await startEnrichment()
    expect(batch).not.toHaveBeenCalled()
    expect(enrich).not.toHaveBeenCalled()
  })

  it('un libro que no se pudo completar se vuelve a intentar como mucho una vez al día', async () => {
    // Nada se completa (enrichBook no pone enrichedAt): todos fallan.
    enrich.mockImplementation(async () => false)
    await startEnrichment()
    expect(enrich).toHaveBeenCalledTimes(45)
    vi.clearAllMocks()
    // Otra apertura de la app, enseguida: ni una consulta.
    await startEnrichment()
    expect(batch).not.toHaveBeenCalled()
    expect(enrich).not.toHaveBeenCalled()
    // Al día siguiente, sí.
    const tried = (await db.meta.get('enrichTried'))!.value as Record<string, number>
    await db.meta.put({ key: 'enrichTried', value: Object.fromEntries(Object.entries(tried).map(([k, t]) => [k, t - RETRY_AFTER - 1])) })
    await startEnrichment()
    expect(enrich).toHaveBeenCalledTimes(45)
  })

  it('si cambia la edición del libro, cuenta como otro intento', async () => {
    enrich.mockImplementation(async () => false)
    await startEnrichment()
    vi.clearAllMocks()
    await db.books.update('b01', { editionId: 'OL99M' })
    await startEnrichment()
    expect(enrich).toHaveBeenCalledTimes(1)
    expect(enrich.mock.calls[0]![0]).toBe('b01')
  })

  it('sin conexión a mitad de pasada, se para', async () => {
    enrich.mockImplementation(async () => {
      if (enrich.mock.calls.length === 2) vi.stubGlobal('navigator', { onLine: false })
      return false
    })
    try {
      await startEnrichment()
    } finally {
      vi.unstubAllGlobals()
    }
    expect(enrich).toHaveBeenCalledTimes(2)
  })

  it('las obras sin enlace directo, todas juntas por autor y título (una llamada por tanda, no dos consultas por libro)', async () => {
    // De cada tanda de 20, Wikidata enlaza 15; las otras 5 van juntas.
    batch.mockImplementation(async (works: string[]) => new Map(works.slice(0, 15).map((w) => [w, { item: 'Q1', countries: [] }])))
    await startEnrichment()
    // Tandas de 20, 20 y 5: en las dos primeras quedan 5 sin enlace; en la última, ninguna.
    expect(byAuthors.mock.calls.map((c) => c[0].length)).toEqual([5, 5])
    expect(byAuthors.mock.calls[0]![0][0]).toMatchObject({ authorQids: [expect.stringMatching(/^Q\d+$/)], titles: expect.arrayContaining(['Obra']) })
    expect(byAuthors.mock.calls.every((c) => c[1]?.background === true)).toBe(true)
    // Cada libro recibe lo encontrado (o null: ya buscado y no está), sin volver a preguntar.
    const first = enrich.mock.calls[0]!
    expect(first[2]).toBeInstanceOf(Map)
    expect([...(first[2] as Map<string, unknown>).values()].some((v) => v === null)).toBe(true)
    // Lo traído de cada autor se comparte entre las tandas de la pasada.
    expect(byAuthors.mock.calls[0]![2]).toBeInstanceOf(Map)
    expect(byAuthors.mock.calls[1]![2]).toBe(byAuthors.mock.calls[0]![2])
  })

  it('si Open Library falla con la obra o con un autor, ese libro no se da por «no está»: va por su cuenta', async () => {
    await db.books.clear()
    await db.books.bulkPut([1, 2, 3].map(book))
    qidsOf.mockImplementation(async (workId: string) => {
      if (workId === 'OL1W') throw new Error('Open Library respondió 503')
      return { qids: ['Q9'], title: 'Obra', complete: workId !== 'OL2W' }
    })
    await startEnrichment()
    // Solo la tercera va con las demás por autor y título.
    expect(byAuthors.mock.calls.map((c) => c[0].map((w) => w.workId))).toEqual([['OL3W']])
    // Las otras dos no están en lo traído: enrichBook las buscará una a una (y, si falla, quedan pendientes).
    const known = enrich.mock.calls[0]![2] as Map<string, unknown>
    expect(known.has('OL1W')).toBe(false)
    expect(known.has('OL2W')).toBe(false)
    expect(known.get('OL3W')).toBeNull()
  })

  it('si la consulta por autor y título falla, la pasada se para sin completar ningún libro', async () => {
    byAuthors.mockRejectedValue(new Error('Wikidata respondió 503'))
    await startEnrichment()
    expect(byAuthors).toHaveBeenCalledTimes(1)
    expect(enrich).not.toHaveBeenCalled()
  })
})

describe('géneros en la cola', () => {
  const linked = async (works: string[]) => new Map(works.map((w) => [w, { item: `Q${w.slice(2, -1)}`, countries: [] }]))

  it('una consulta para cada 50 libros, de fondo, y cada libro la recibe', async () => {
    batch.mockImplementation(linked)
    await db.books.bulkPut(Array.from({ length: 15 }, (_, i) => book(i + 46)))
    await startEnrichment()
    expect(genres.mock.calls.map((c) => c[0].length)).toEqual([50, 10])
    expect(genres.mock.calls.every((c) => c[1]?.background === true)).toBe(true)
    expect(enrich).toHaveBeenCalledTimes(60)
    expect(enrich.mock.calls.every((c) => c[3] instanceof Map)).toBe(true)
  })

  it('no pregunta por los ya completados (repaso) ni por los que tienen géneros puestos a mano', async () => {
    batch.mockImplementation(linked)
    await db.books.clear()
    await db.books.bulkPut([
      book(1),
      { ...book(2), enrichedAt: 1 },
      { ...book(3), genres: { ids: ['horror'], source: 'manual' } },
    ])
    await startEnrichment()
    expect(genres.mock.calls.map((c) => c[0])).toEqual([['Q1']])
    expect(enrich).toHaveBeenCalledTimes(3)
  })

  it('si la consulta de géneros falla, esa tanda no se da por completada y no se sigue', async () => {
    batch.mockImplementation(linked)
    genres.mockRejectedValue(new Error('500'))
    await db.books.bulkPut(Array.from({ length: 15 }, (_, i) => book(i + 46)))
    await startEnrichment()
    expect(genres).toHaveBeenCalledTimes(1)
    expect(enrich).toHaveBeenCalledTimes(50)
    expect(enrich.mock.calls.every((c) => c[3] === null)).toBe(true)
  })
})
