import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { cacheFor, COVERS_CACHE, COVERS_L_CACHE } from './coverCache'
import { checkCover } from './covers'

/** Image falsa: carga con un tamaño, falla (404) o no responde nunca. */
function fakeImage(behaviour: 'load' | 'error' | 'hang', size = { w: 36, h: 54 }) {
  vi.stubGlobal(
    'Image',
    class {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      naturalWidth = size.w
      naturalHeight = size.h
      set src(v: string) {
        if (!v) return
        if (behaviour === 'load') setTimeout(() => this.onload?.(), 0)
        if (behaviour === 'error') setTimeout(() => this.onerror?.(), 0)
      }
    },
  )
}

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('comprobar portadas', () => {
  it('una que existe con forma de portada vale y se recuerda', async () => {
    fakeImage('load')
    expect(await checkCover(1)).toBe(true)
    expect((await db.covers.get(1))?.ok).toBe(true)
  })
  it('una apaisada (un logotipo, una página) no vale', async () => {
    fakeImage('load', { w: 100, h: 60 })
    expect(await checkCover(2)).toBe(false)
  })
  it('si Open Library dice que no hay (404), no vale y se recuerda', async () => {
    fakeImage('error')
    expect(await checkCover(3)).toBe(false)
    expect((await db.covers.get(3))?.ok).toBe(false)
  })
  it('si no llega a tiempo, no se marca como mala para siempre', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fakeImage('hang')
    const p = checkCover(4)
    await vi.advanceTimersByTimeAsync(16_000)
    expect(await p).toBe(true)
    expect(await db.covers.get(4)).toBeUndefined()
  })
})

describe('cachés de portadas', () => {
  it('M en la grande, L en la pequeña, S (de comprobar) en ninguna', () => {
    expect(cacheFor('/b/id/1-M.jpg')).toBe(COVERS_CACHE)
    expect(cacheFor('/b/id/1-L.jpg')).toBe(COVERS_L_CACHE)
    expect(cacheFor('/b/id/1-S.jpg')).toBeNull()
  })
})
