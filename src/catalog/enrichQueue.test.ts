/**
 * La cola de completar, lo más despacio posible con Wikidata (pedido por el
 * usuario el 24-12-2026): de 20 en 20 con una consulta para todos, un libro
 * detrás de otro, y se para si Wikidata no responde.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import type { Book } from '../lib/model'
import { enrichBook } from './enrich'
import { getEnrichPending, subscribeEnrichPending } from './enrichProgress'
import { queueTiming, startEnrichment } from './enrichQueue'
import { wikidataForWorks } from './wikidata'

vi.mock('./enrich', () => ({ enrichBook: vi.fn(async (id: string) => (await db.books.update(id, { enrichedAt: Date.now() }), true)) }))
vi.mock('./wikidata', () => ({ WORKS_PER_QUERY: 20, wikidataForWorks: vi.fn(async () => new Map()) }))

const batch = vi.mocked(wikidataForWorks)
const enrich = vi.mocked(enrichBook)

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
})
