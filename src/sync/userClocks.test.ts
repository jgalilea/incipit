/**
 * Nada automático pisa lo que decide el usuario, se decida a los 0 ms de dar de alta el libro o en un
 * dispositivo con el reloj atrasado (lo encontró la primera ejecución en GitHub, 27-12-2026). La hora es
 * falsa en todo: el resultado no depende de lo rápida que sea la máquina.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { automatic } from './clocks'
import { activate, device, linkWithKey, setupDevices, sync, TODAY, type Device } from './testing'

setupDevices()

const T = Date.UTC(2026, 11, 27, 12)
const HOUR = 3_600_000
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T)
})
afterEach(() => void vi.useRealTimers())

const get = async (d: Device, id: string) => (await d.db.books.get(id))!

/** Dos dispositivos con un libro recién dado de alta (en `T`). */
async function pair() {
  const a = await device('a')
  const { id } = await a.repo.addBook(
    { title: 'Dune', authors: ['Frank Herbert'], workId: 'OL1W', editionId: 'OL1M', pages: 500, source: 'goodreads', match: { state: 'matched' } },
    'toRead',
    TODAY,
  )
  const key = await activate(a)
  const b = await device('b')
  await linkWithKey(b, key)
  return { a, b, id }
}

/** Lo automático cambia de edición `times` veces. */
async function changeEditions(d: Device, id: string, times: number) {
  for (let i = 0; i < times; i++) {
    const book = await get(d, id)
    await d.db.books.put(automatic({ ...book, editionId: `OL${i + 2}M`, title: `Otra ${i}`, pages: 100 + i, updatedAt: d.repo.stamp() }))
  }
}

async function converge(first: Device, second: Device, id: string) {
  for (const d of [first, second, first, second]) await sync(d)
  const book = await get(first, id)
  expect(await get(second, id)).toEqual(book)
  return book
}

/** Cuándo decide el usuario, respecto al alta. */
const WHEN = [0, 1, 5, 20, 500, -HOUR]

const DECISIONS = {
  'fija la edición que ve': {
    decide: (d: Device, id: string) => d.repo.updateBook(id, { editionId: 'OL1M', title: 'Dune', pages: 500, editionPinned: true }),
    stays: { editionPinned: true, editionId: 'OL1M', title: 'Dune', pages: 500 },
  },
  // Lo que escribe «Original» en Revisar, sin marcas.
  'pide el idioma original': {
    decide: async (d: Device, id: string) => {
      const book = await get(d, id)
      await d.db.books.put({ ...book, language: 'original', match: { ...book.match!, state: 'error' }, updatedAt: d.repo.stamp() })
    },
    stays: { language: 'original', match: { state: 'error' } },
  },
  'escribe el título': {
    decide: (d: Device, id: string) => d.repo.updateBook(id, { title: 'Mi título', manualTitle: true }),
    stays: { title: 'Mi título', manualTitle: true },
  },
}

const CASES = WHEN.flatMap((when) => [1, 2, 3, 4, 5].flatMap((times) => (['a', 'b'] as const).map((first) => [when, times, first] as const)))

describe.each(Object.entries(DECISIONS))('el usuario %s', (_, { decide, stays }) => {
  it.each(CASES)('a %i ms del alta, frente a %i cambios automáticos (sube antes: %s)', async (when, times, first) => {
    const { a, b, id } = await pair()
    vi.setSystemTime(T + when)
    await decide(b, id)
    vi.setSystemTime(T + 2000)
    await changeEditions(a, id, times)
    vi.setSystemTime(T + HOUR)
    expect(await converge(...(first === 'a' ? ([a, b] as const) : ([b, a] as const)), id)).toMatchObject(stays)
  })
})

describe('dos decisiones seguidas: gana la última', () => {
  const rate = async (d: Device, id: string, at: number, rating: number) => {
    vi.setSystemTime(T + at)
    await d.repo.updateBook(id, { rating })
  }

  it.each([
    [0, 2],
    [5, 50],
    [999, 1001],
    [1500, 2500],
    [3990, 4010],
    [3000, 9000],
  ])('en dos dispositivos, a %i y %i ms del alta, en los dos órdenes', async (early, late) => {
    for (const [older, newer] of [['a', 'b'], ['b', 'a']] as const) {
      vi.setSystemTime(T)
      const devices = await pair()
      // La última, la nota menor: si empataran los relojes ganaría la mayor.
      await rate(devices[older], devices.id, early, 8)
      await rate(devices[newer], devices.id, late, 3)
      vi.setSystemTime(T + HOUR)
      expect((await converge(devices[older], devices[newer], devices.id)).rating).toBe(3)
    }
  })

  it('en el mismo, y en el otro después de recibirla; el reloj del libro nunca queda por debajo de sus campos', async () => {
    const { a, b, id } = await pair()
    await rate(a, id, 5, 9)
    await rate(a, id, 6, 4)
    expect((await converge(a, b, id)).rating).toBe(4)
    await rate(b, id, 7, 2)
    const book = await converge(b, a, id)
    expect(book.rating).toBe(2)
    const clocks = (book as unknown as { clocks: Record<string, number> }).clocks
    expect(book.updatedAt).toBeGreaterThanOrEqual(Math.max(...Object.values(clocks)))
  })
})
