/**
 * La obra y sus ediciones se piden a la vez (fase 5): mismo resultado y mismos errores que en serie, y
 * cancelar sigue cancelándolo todo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { CatalogError, resetSlots } from './openLibrary'
import { resolveWork } from './search'

vi.mock('./covers', async (orig) => ({ ...(await orig<typeof import('./covers')>()), checkCover: vi.fn(async () => true) }))

beforeEach(async () => {
  await db.delete()
  await db.open()
  resetSlots()
})
afterEach(() => vi.unstubAllGlobals())

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const WORK = { key: '/works/OL1W', title: 'Dune' }
const EDITIONS = { entries: [{ key: '/books/OL1M', title: 'Dune', isbn_13: ['9788466353779'], covers: [5] }] }

/** Un Open Library en el que cada petición se contesta a mano. */
function manualFetch() {
  const calls: { url: string; signal: AbortSignal; answer: (r: Response) => void }[] = []
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    return new Promise<Response>((resolve, reject) => {
      const signal = init.signal!
      if (signal.aborted) return reject(new DOMException('abortada', 'AbortError'))
      signal.addEventListener('abort', () => reject(new DOMException('abortada', 'AbortError')), { once: true })
      calls.push({ url, signal, answer: resolve })
    })
  })
  const find = async (part: string) => {
    await vi.waitFor(() => expect(calls.some((c) => c.url.includes(part))).toBe(true))
    return calls.find((c) => c.url.includes(part))!
  }
  return { calls, work: () => find('/works/OL1W.json'), editions: () => find('/editions.json') }
}

describe('resolveWork', () => {
  it('pide las ediciones sin esperar a la obra, y el resultado es el de siempre', async () => {
    const ol = manualFetch()
    const result = resolveWork('OL1W')
    const work = await ol.work()
    const editions = await ol.editions()
    editions.answer(json(EDITIONS))
    work.answer(json(WORK))
    expect(await result).toMatchObject({ workId: 'OL1W', work: WORK, main: { edition: EDITIONS.entries[0] } })
  })

  it('si la obra no existe, cancela las ediciones y da null', async () => {
    const ol = manualFetch()
    const result = resolveWork('OL1W')
    const editions = await ol.editions()
    ;(await ol.work()).answer(json({}, 404))
    expect(await result).toBeNull()
    expect(editions.signal.aborted).toBe(true)
  })

  it('si falla la obra, sale su error y se cancelan las ediciones', async () => {
    const ol = manualFetch()
    const result = resolveWork('OL1W', 'es', { retries: 0 })
    const failed = result.catch((e: unknown) => e)
    const editions = await ol.editions()
    ;(await ol.work()).answer(json({}, 500))
    expect(await failed).toMatchObject({ kind: 'server', status: 500 })
    expect(editions.signal.aborted).toBe(true)
  })

  it('si fallan las ediciones antes que la obra, sale su error cuando toca', async () => {
    const ol = manualFetch()
    const failed = resolveWork('OL1W', 'es', { retries: 0 }).catch((e: unknown) => e)
    ;(await ol.editions()).answer(json({}, 503))
    await new Promise((r) => setTimeout(r, 20))
    ;(await ol.work()).answer(json(WORK))
    expect(await failed).toMatchObject({ kind: 'server', status: 503 })
  })

  it('cancelar desde fuera cancela las dos peticiones', async () => {
    const ol = manualFetch()
    const ctrl = new AbortController()
    const failed = resolveWork('OL1W', 'es', { signal: ctrl.signal }).catch((e: unknown) => e)
    const work = await ol.work()
    const editions = await ol.editions()
    ctrl.abort()
    const error = await failed
    expect(error).toBeInstanceOf(CatalogError)
    expect(error).toMatchObject({ kind: 'aborted' })
    expect([work.signal.aborted, editions.signal.aborted]).toEqual([true, true])
  })

  it('con la señal ya cancelada no queda ningún rechazo sin atender', async () => {
    const ol = manualFetch()
    const ctrl = new AbortController()
    ctrl.abort()
    await expect(resolveWork('OL1W', 'es', { signal: ctrl.signal })).rejects.toMatchObject({ kind: 'aborted' })
    // Vitest da la ejecución por fallida si aquí queda algo sin atender.
    await new Promise((r) => setTimeout(r, 50))
    expect(ol.calls.every((c) => c.signal.aborted)).toBe(true)
  })
})
