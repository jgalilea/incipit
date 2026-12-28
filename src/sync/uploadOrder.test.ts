/**
 * Cada libro sube en la misma petición que sus lecturas (fase 5): antes subían todos los libros y después
 * todas las lecturas, y el dispositivo que sincronizaba a media subida pasaba los «Leyendo» a «Pendiente».
 */
import { describe, expect, it, vi } from 'vitest'
import type { Status } from '../lib/model'
import { activate, device, fakeFetch, linkWithKey, live, setupDevices, silence, sync, TODAY, type Device } from './testing'

setupDevices()

type Change = { kind: string; id: string; data: { bookId?: string; status?: Status } }

/** Lo que manda el dispositivo en cada petición; con `cutAt`, la red se corta en la petición número `cutAt`. */
function spy(dev: Device, cutAt = 0) {
  const sent: Change[][] = []
  let calls = 0
  dev.beforeSend = async (path, body) => {
    if (path !== '/api/sync') return
    if (++calls === cutAt) throw new TypeError('sin red')
    sent.push((body as { changes: Change[] }).changes)
  }
  return sent
}

interface Spec {
  id: string
  status: Status
  /** Lecturas terminadas de antes. */
  past?: number
  notes?: string
}

/** Libros con las lecturas que corresponden a su estado; la abierta es la primera por id. */
async function add(dev: Device, specs: Spec[]) {
  await dev.db.transaction('rw', dev.db.books, dev.db.readings, async () => {
    for (const { id, status, past = 0, notes = '' } of specs) {
      await dev.db.books.put({
        id,
        title: id,
        authors: ['X'],
        status,
        notes,
        rating: 0,
        progressUnit: null,
        editionPinned: false,
        language: 'es',
        addedAt: TODAY,
        source: 'manual',
        updatedAt: dev.repo.stamp(),
        deleted: 0,
      })
      const results = [...(status === 'reading' ? ['ongoing'] : status === 'read' ? ['finished'] : []), ...Array(past).fill('finished')]
      for (const [i, result] of results.entries())
        await dev.db.readings.put({
          id: `${id}-r${String(i).padStart(3, '0')}`,
          bookId: id,
          start: '2026-01-01',
          end: result === 'ongoing' ? null : '2026-02-01',
          result: result as 'ongoing' | 'finished',
          progress: [],
          updatedAt: dev.repo.stamp(),
          deleted: 0,
        })
    }
  })
}

const reading = (n: number): Spec[] => Array.from({ length: n }, (_, i) => ({ id: `b${String(i).padStart(4, '0')}`, status: 'reading' as const }))
const statuses = async (d: Device) => Object.fromEntries((await live(d)).map((b) => [b.id, b.status]))

/** Dos dispositivos vinculados, sin libros. */
async function pair() {
  const a = await device('a')
  const key = await activate(a)
  const b = await device('b')
  await linkWithKey(b, key)
  return { a, b, key }
}

/** `b` no ha cambiado ningún estado ni ha subido nada: lo que tiene es como en `a`. */
async function untouched(a: Device, b: Device, sent: Change[][]) {
  expect(sent.flat()).toEqual([])
  const mine = await statuses(a)
  for (const [id, status] of Object.entries(await statuses(b))) expect(status, id).toBe(mine[id])
  expect(await b.db.books.where('dirty').equals(1).count()).toBe(0)
}

/** Ninguna petición lleva un libro sin todas las lecturas de ese libro que se suben alguna vez después. */
function together(sent: Change[][]) {
  const bookAt = new Map<string, number>()
  sent.forEach((batch, i) => {
    for (const c of batch) if (c.kind === 'book') bookAt.set(c.id, i)
  })
  sent.forEach((batch, i) => {
    for (const c of batch) if (c.kind === 'reading') expect(i, c.id).toBeLessThanOrEqual(bookAt.get(c.data.bookId!)!)
  })
}

describe('subir cada libro con sus lecturas', () => {
  it('200 «Leyendo» y la red cortada en la segunda petición: el otro no cambia ni sube nada', async () => {
    const { a, b } = await pair()
    await add(a, reading(200))
    const fromA = spy(a, 2)
    await sync(a)
    expect(a.state.getSyncStatus().phase).toBe('offline')
    const fromB = spy(b)
    await sync(b)
    expect((await live(b)).length).toBeGreaterThan(0)
    await untouched(a, b, fromB)
    await sync(a)
    await sync(b)
    expect((await live(b)).filter((x) => x.status === 'reading')).toHaveLength(200)
    await untouched(a, b, fromB)
    together(fromA)
  }, 20_000)

  it('vincular por primera vez mientras el otro aún está subiendo: igual', async () => {
    const a = await device('a')
    await add(a, reading(200))
    spy(a, 2)
    const key = await activate(a)
    expect(a.state.getSyncStatus().phase).toBe('offline')
    const b = await device('b')
    const fromB = spy(b)
    await linkWithKey(b, key)
    expect((await live(b)).length).toBeGreaterThan(0)
    await untouched(a, b, fromB)
    await sync(a)
    await sync(b)
    expect((await live(b)).length).toBe(200)
    await untouched(a, b, fromB)
  }, 20_000)

  it('un libro con más lecturas de las que caben: las lecturas antes; sin el libro, el otro no hace nada', async () => {
    const { a, b } = await pair()
    await add(a, [{ id: 'largo', status: 'reading', past: 200 }, { id: 'otro', status: 'reading' }])
    const fromA = spy(a, 2)
    await sync(a)
    expect(fromA[0]!.every((c) => c.kind === 'reading' && c.data.bookId === 'largo')).toBe(true)
    const fromB = spy(b)
    await sync(b)
    expect(await live(b)).toEqual([])
    await untouched(a, b, fromB)
    await sync(a)
    await sync(b)
    expect(await statuses(b)).toEqual({ largo: 'reading', otro: 'reading' })
    expect(await b.db.readings.count()).toBe(202)
    await untouched(a, b, fromB)
    together(fromA)
  }, 20_000)

  it('si el otro ya tenía ese libro, las lecturas sueltas lo ponen como en el primero y acaban iguales', async () => {
    const { a, b } = await pair()
    await add(a, [{ id: 'largo', status: 'toRead' }])
    await sync(a)
    await sync(b)
    await add(a, [{ id: 'largo', status: 'reading', past: 200 }])
    spy(a, 2)
    await sync(a)
    await sync(b)
    // Ya sabe que se está leyendo (con la lectura abierta); el libro llega después y dice lo mismo.
    expect(await statuses(b)).toEqual({ largo: 'reading' })
    await sync(a)
    await sync(b)
    await sync(a)
    expect(await statuses(a)).toEqual({ largo: 'reading' })
    expect(await statuses(b)).toEqual({ largo: 'reading' })
    expect((await a.db.readings.toArray()).filter((r) => !r.deleted)).toHaveLength(201)
  }, 20_000)

  it('con los lotes partidos hasta de uno en uno, cada lectura va antes que su libro y se sube todo', async () => {
    const { a } = await pair()
    await add(a, [...reading(8), { id: 'z', status: 'read', past: 3 }])
    const fromA = spy(a)
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const n = String(input) === '/api/sync' ? (JSON.parse(init!.body as string) as { changes: unknown[] }).changes.length : 0
      return n > 1 ? new Response('{"error":"tooLarge"}', { status: 413 }) : fakeFetch(input, init)
    })
    const progress: { sent: number; total: number }[] = []
    const off = a.state.subscribeSyncStatus(() => {
      const p = a.state.getSyncStatus().progress
      if (p) progress.push(p)
    })
    await sync(a)
    off()
    expect(a.state.getSyncStatus()).toMatchObject({ phase: 'idle' })
    const accepted = fromA.filter((x) => x.length === 1)
    expect(accepted).toHaveLength(9 + 12)
    expect(fromA.every((x) => x.length > 0)).toBe(true)
    together(accepted)
    expect(progress.at(-1)).toMatchObject({ sent: 21, total: 21 })
  })

  it('un libro apartado no retiene sus lecturas, ni una lectura apartada a su libro', async () => {
    const { a } = await pair()
    await add(a, [{ id: 'malo', status: 'reading' }, { id: 'bueno', status: 'reading', past: 1 }, { id: 'resto', status: 'reading' }])
    const refused = new Set(['malo', 'bueno-r000'])
    const accepted: string[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const changes = String(input) === '/api/sync' ? (JSON.parse(init!.body as string) as { changes: Change[] }).changes : []
      if (changes.some((c) => refused.has(c.id))) return new Response('{"error":"tooLarge"}', { status: 413 })
      accepted.push(...changes.map((c) => c.id))
      return fakeFetch(input, init)
    })
    await sync(a)
    expect(a.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'tooLarge', skipped: 2 })
    expect(accepted.sort()).toEqual(['bueno', 'bueno-r001', 'malo-r000', 'resto', 'resto-r000'])
  })

  it('suben también las lecturas sueltas: con su libro ya subido o sin libro', async () => {
    const { a } = await pair()
    await add(a, [{ id: 'x', status: 'reading' }])
    await sync(a)
    const [r] = await a.db.readings.toArray()
    await a.db.readings.put({ ...r!, progress: [{ date: TODAY, fraction: 0.5 }], updatedAt: a.repo.stamp() })
    await a.db.readings.put({ ...r!, id: 'suelta', bookId: 'no-existe', updatedAt: a.repo.stamp() })
    await add(a, [{ id: 'y', status: 'toRead' }])
    const fromA = spy(a)
    await sync(a)
    expect(fromA.flat().map((c) => c.id).sort()).toEqual(['suelta', 'x-r000', 'y'])
  })

  it('al azar: se corte donde se corte la subida, el otro no cambia ningún estado', async () => {
    let seed = 5
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let run = 0; run < 3; run++) {
      const specs: Spec[] = Array.from({ length: 160 + random(120) }, (_, i) => ({
        id: `v${run}-${String(i).padStart(4, '0')}`,
        status: (['reading', 'toRead', 'read'] as const)[random(3)]!,
        past: random(8) ? random(3) : random(30),
        notes: 'n'.repeat(random(2500)),
      }))
      for (let cut = 2; ; cut++) {
        const { a, b } = await pair()
        await add(a, specs)
        const fromA = spy(a, cut)
        await sync(a)
        silence(a)
        const done = a.state.getSyncStatus().phase === 'idle'
        const fromB = spy(b)
        await sync(b)
        await untouched(a, b, fromB)
        // Cada libro que ha llegado, con todas sus lecturas.
        const readings = await b.db.readings.toArray()
        for (const book of await live(b)) {
          const mine = await a.db.readings.where('bookId').equals(book.id).count()
          expect(readings.filter((r) => r.bookId === book.id), book.id).toHaveLength(mine)
        }
        together(fromA)
        for (const batch of fromA) expect(batch.length).toBeLessThanOrEqual(150)
        if (done) {
          expect((await live(b)).length).toBe(specs.length)
          expect(cut).toBeGreaterThan(3)
          break
        }
      }
    }
  }, 120_000)
})
