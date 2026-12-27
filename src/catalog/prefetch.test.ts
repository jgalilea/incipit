import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book } from '../lib/model'
import { MAX_COVERS } from './coverCache'
import { coverPriority, prefetchCovers } from './prefetch'

afterEach(() => vi.unstubAllGlobals())

const book = (i: number, status: Book['status']) => ({ id: `b${i}`, coverId: i, status }) as Book

describe('portadas por adelantado', () => {
  it('pide solo las que caben en la caché, por orden de prioridad', async () => {
    const asked: number[] = []
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('caches', { open: async () => ({ match: async () => undefined, put: async () => undefined }) })
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(Number(/\/(\d+)-M/.exec(url)![1]))
      return { ok: false }
    })
    // Más libros de los que caben; los que se están leyendo, al final de la lista (y uno repite portada).
    const books = [
      ...Array.from({ length: MAX_COVERS + 100 }, (_, i) => book(i + 1, 'toRead')),
      book(9001, 'reading'),
      book(9001, 'reading'),
      { id: 'sin', status: 'reading' } as Book,
    ]
    await prefetchCovers(coverPriority(books))
    expect(asked).toHaveLength(MAX_COVERS)
    expect(asked[0]).toBe(9001)
    expect(Math.max(...asked.filter((id) => id !== 9001))).toBe(MAX_COVERS - 1)
    // Al volver a llamar, las que no caben siguen sin pedirse.
    await prefetchCovers(coverPriority(books))
    expect(asked).toHaveLength(MAX_COVERS)
  })
})
