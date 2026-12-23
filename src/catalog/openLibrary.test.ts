import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { CatalogError, catalogUrl, getAuthor, getEditions, getWork, olJson, trimHttpCache } from './openLibrary'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('acceso a los catálogos', () => {
  it('solo pide a los sitios permitidos y por https', () => {
    expect(catalogUrl('/works/OL1W.json').href).toBe('https://openlibrary.org/works/OL1W.json')
    expect(catalogUrl('https://query.wikidata.org/sparql?x=1').hostname).toBe('query.wikidata.org')
    for (const bad of [
      'https://openlibrary.org.evil.example/x',
      'http://openlibrary.org/x',
      '//evil.example/x',
      'javascript:alert(1)',
      'https://evil.example',
    ]) {
      expect(() => catalogUrl(bad), bad).toThrow(CatalogError)
    }
  })

  it('los ids con forma rara cuentan como «no está» y no se piden', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(await getWork('OL1W/../../x')).toBeNull()
    expect(await getAuthor('.evil.example/x')).toBeNull()
    expect(await getEditions('nada')).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('peticiones iguales a la vez se comparten', async () => {
    const fetch = vi.fn(async () => json({ key: '/works/OL1W', title: 'Dune' }))
    vi.stubGlobal('fetch', fetch)
    const [a, b, c] = await Promise.all([getWork('OL1W'), getWork('OL1W'), getWork('OL1W')])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect([a?.title, b?.title, c?.title]).toEqual(['Dune', 'Dune', 'Dune'])
  })

  it('un 429 con Retry-After espera lo que dice el servidor', async () => {
    vi.useFakeTimers()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429, { 'Retry-After': '7' }))
      .mockResolvedValueOnce(json({ ok: 1 }))
    vi.stubGlobal('fetch', fetch)
    const p = olJson<{ ok: number }>('/x.json', { signal: new AbortController().signal })
    await vi.advanceTimersByTimeAsync(6_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(await p).toEqual({ ok: 1 })
  })

  it('una respuesta que no es JSON (una página de error) no se usa ni se guarda', async () => {
    const fetch = vi.fn(async () => new Response('<html>portal cautivo</html>', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    await expect(olJson('/x.json', { persist: true, retries: 0 })).rejects.toThrow(/no se entiende/)
    expect(await db.http.count()).toBe(0)
  })

  it('no más de 4 peticiones a la vez a Open Library', async () => {
    let now = 0
    let peak = 0
    const fetch = vi.fn(async () => {
      peak = Math.max(peak, ++now)
      await new Promise((r) => setTimeout(r, 5))
      now--
      return json({})
    })
    vi.stubGlobal('fetch', fetch)
    await Promise.all(Array.from({ length: 12 }, (_, i) => olJson(`/w${i}.json`)))
    expect(fetch).toHaveBeenCalledTimes(12)
    expect(peak).toBe(4)
  })

  it('la caché de respuestas se recorta: fuera lo de hace más de 30 días', async () => {
    await db.http.bulkPut([
      { url: 'https://openlibrary.org/viejo', body: 1, fetchedAt: Date.now() - 40 * 86_400_000 },
      { url: 'https://openlibrary.org/nuevo', body: 2, fetchedAt: Date.now() },
    ])
    expect(await trimHttpCache()).toBe(1)
    expect((await db.http.toArray()).map((h) => h.url)).toEqual(['https://openlibrary.org/nuevo'])
  })
})
