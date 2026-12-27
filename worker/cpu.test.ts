/**
 * Presupuesto de CPU de cada petición (pedido por el usuario el 23-12-2026).
 *
 * El plan gratuito de Workers da 10 ms de CPU por petición; si se pasa a menudo,
 * Cloudflare corta la petición (error 1102). Aquí se mide el peor caso que el
 * servidor admite en cada ruta, sin contar el tiempo de la base de datos (en
 * Cloudflare, esperar a D1 no es CPU). Lo que pase de los límites (`LIMITS`)
 * recibe `tooLarge` y el cliente lo parte (src/sync/engine.test.ts).
 *
 * El presupuesto aquí es de 6 ms: en producción cada petición suma ~2 ms más
 * (lo que se vio en las analíticas de Cloudflare con peticiones mínimas). En CI
 * se ajusta a lo lenta que sea la máquina (worker/test/budget.ts).
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIMITS, type WireRecord } from '../src/sync/protocol'
import type { SyncRecord } from '../src/sync/merge'
import { SoftAuthenticator } from './test/authenticator'
import { cpuBudget, measureReference } from './test/budget'
import { Device, makeEnv, ORIGIN } from './test/helpers'
import type { Env } from './env'

const BASE_MS = 6
/** El de esta máquina: se calcula antes de las pruebas. */
let budgetMs = BASE_MS

/**
 * Tiempo de CPU de este proceso, en ms. No el reloj de pared: con toda la batería
 * de pruebas en paralelo, la máquina va cargada y el reloj se infla.
 */
function cpuNow(): number {
  const u = process.cpuUsage()
  return (u.user + u.system) / 1000
}

beforeAll(() => {
  const reference = measureReference(cpuNow)
  budgetMs = cpuBudget(BASE_MS, reference, !!process.env.CI)
  console.log(`referencia: ${reference.toFixed(2)} ms · presupuesto: ${budgetMs.toFixed(1)} ms`)
})
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true, hostname: 'incipit.test' }))
})
afterEach(() => vi.restoreAllMocks())

/** Entorno cuyo D1 apunta el tiempo que pasa dentro (para restarlo: no es CPU del Worker en Cloudflare). */
function timedEnv(): { env: Env; dbTime: () => number; reset: () => void } {
  const { env } = makeEnv()
  let spent = 0
  const wrap = <T extends object>(o: T): T =>
    new Proxy(o, {
      get(target, prop, recv) {
        const v = Reflect.get(target, prop, recv)
        if (typeof v !== 'function') return v
        return (...args: unknown[]) => {
          const t0 = cpuNow()
          const out = v.apply(target, args)
          spent += cpuNow() - t0
          return out && typeof out === 'object' && !(out instanceof Promise) ? wrap(out) : out
        }
      },
    })
  env.DB = wrap(env.DB)
  return { env, dbTime: () => spent, reset: () => (spent = 0) }
}

/**
 * CPU (sin la base de datos) de `run`: la mediana de varias veces, tras calentar.
 * Si `run` devuelve un número, esa es la medida (cuando hay que preparar cosas antes).
 */
async function cpu(t: ReturnType<typeof timedEnv>, run: (i: number) => Promise<unknown>, times = 5): Promise<number> {
  for (let i = 0; i < 2; i++) await run(-1 - i)
  const out: number[] = []
  for (let i = 0; i < times; i++) {
    t.reset()
    const t0 = cpuNow()
    const measured = await run(i)
    out.push(typeof measured === 'number' ? measured : cpuNow() - t0 - t.dbTime())
  }
  return out.sort((a, b) => a - b)[Math.floor(out.length / 2)]!
}

/** Un libro como los de verdad (emparejado, completado, con notas y relojes), de ~1,3 KB. */
function realBook(id: string, at: number, variant = 0): SyncRecord {
  const fields: Record<string, unknown> = {
    title: `El nombre del viento, edición ${variant} de coleccionista`,
    authors: ['Patrick Rothfuss', `Autor ${variant}`],
    series: `Crónica del asesino de reyes ${variant}`,
    seriesIndex: String(1 + variant),
    seriesSource: 'wikidata',
    pages: 880 + variant,
    coverId: 12345678 + variant,
    isbn: '9788401352836',
    publisher: `Plaza & Janés ${variant}`,
    year: 2009 + variant,
    originalYear: 2007,
    workId: 'OL8479867W',
    editionId: `OL2486${variant}M`,
    editionPinned: variant % 2 === 1,
    language: variant % 2 ? 'original' : 'es',
    status: variant % 2 ? 'reading' : 'read',
    rating: 1 + (variant % 10),
    notes: `Notas ${variant}: `.padEnd(220, 'texto de las notas del usuario sobre el libro y su lectura. '),
    progressUnit: variant % 2 ? 'pages' : null,
    addedAt: '2024-03-1' + (variant % 10),
    source: 'goodreads',
    goodreadsIds: [String(186074 + variant)],
    goodreadsFormat: 'Paperback',
    match: { state: 'matched', confidence: 'high', via: 'isbn', reviewed: variant % 2 === 0, sourceTitle: 'The Name of the Wind', sourceAuthor: 'Patrick Rothfuss' },
    countries: ['Estados Unidos'],
    enrichedAt: 1766500000000 + variant,
    dataReviewed: variant % 2 === 0,
    deleted: 0,
  }
  const clocks: Record<string, number> = {}
  for (const k of Object.keys(fields)) clocks[k] = at
  return { id, updatedAt: at, clocks, ...fields }
}

/** Tantos registros como admite una petición: hasta `LIMITS.pushBatch` y sin pasar de `LIMITS.requestBytes`. */
function fullBatch(make: (i: number) => SyncRecord, kind: WireRecord['kind'] = 'book'): WireRecord[] {
  const out: WireRecord[] = []
  for (let i = 0; i < LIMITS.pushBatch; i++) {
    const next = [...out, { kind, id: make(i).id, data: make(i) }]
    if (JSON.stringify({ cursor: 0, changes: next }).length > LIMITS.requestBytes - 200) break
    out.push(next.at(-1)!)
  }
  return out
}

describe(`presupuesto de CPU por petición (≤ ${BASE_MS} ms en el peor caso admitido)`, () => {
  it('subir un lote lleno de libros nuevos', async () => {
    const t = timedEnv()
    let round = 0
    const batch = fullBatch((i) => realBook(`b${i}`, 1000))
    expect(batch.length).toBeGreaterThan(40)
    const ms = await cpu(t, async () => {
      const d = new Device(t.env, 'p', ORIGIN, `10.0.0.${++round}`)
      await d.createAccount()
      t.reset()
      const t0 = cpuNow()
      const r = await d.sync(0, batch)
      const spent = cpuNow() - t0 - t.dbTime()
      expect(r.status).toBe(200)
      return spent
    })
    console.log(`subir lote lleno: ${ms.toFixed(1)} ms`)
    expect(ms).toBeLessThan(budgetMs)
  })

  it('fundir un lote lleno en el que todos los campos de todos los libros chocan (lo más caro)', async () => {
    const t = timedEnv()
    const d = new Device(t.env)
    await d.createAccount()
    const base = fullBatch((i) => realBook(`b${i}`, 1000, 0))
    expect((await d.sync(0, base)).status).toBe(200)
    // Mismos relojes y valores distintos en cada campo: hay que comparar cada uno en JSON.
    const ms = await cpu(t, async (i) => {
      const clash = base.map((w) => ({ ...w, data: realBook(w.id, 1000, 3 + Math.abs(i)) }))
      expect((await d.sync(0, clash)).status).toBe(200)
    })
    console.log(`fundir lote lleno con choques en todos los campos: ${ms.toFixed(1)} ms`)
    expect(ms).toBeLessThan(budgetMs)
  })

  it('fundir el máximo de lecturas pequeñas', async () => {
    const t = timedEnv()
    const d = new Device(t.env)
    await d.createAccount()
    const reading = (i: number, v: number): SyncRecord => {
      const f = { bookId: `b${i}`, start: '2026-11-0' + (v % 9), end: null, result: v % 2 ? 'ongoing' : 'finished', progress: [{ date: '2026-11-01', fraction: v / 10 }], deleted: 0 }
      const clocks: Record<string, number> = {}
      for (const k of Object.keys(f)) clocks[k] = 1000
      return { id: `r${i}`, updatedAt: 1000, clocks, ...f }
    }
    const base = fullBatch((i) => reading(i, 0), 'reading')
    expect(base.length).toBe(LIMITS.pushBatch)
    expect((await d.sync(0, base)).status).toBe(200)
    const ms = await cpu(t, async (i) => {
      expect((await d.sync(0, base.map((w, k) => ({ ...w, data: reading(k, 1 + Math.abs(i)) })))).status).toBe(200)
    })
    console.log(`fundir ${LIMITS.pushBatch} lecturas: ${ms.toFixed(1)} ms`)
    expect(ms).toBeLessThan(budgetMs)
  })

  it('un registro del tamaño máximo (64 KB), nuevo y fundido', async () => {
    const t = timedEnv()
    const d = new Device(t.env)
    await d.createAccount()
    const big = (v: number): SyncRecord => ({ ...realBook('big', 1000, v), notes: 'x'.repeat(LIMITS.recordBytes - 2_000) + v })
    const ms = await cpu(t, async (i) => {
      expect((await d.sync(0, [{ kind: 'book', id: 'big', data: big(Math.abs(i)) }])).status).toBe(200)
    })
    console.log(`registro de 64 KB: ${ms.toFixed(1)} ms`)
    expect(ms).toBeLessThan(budgetMs)
  })

  it('bajar una página llena (hasta 500 registros o el tope de bytes)', async () => {
    const t = timedEnv()
    const phone = new Device(t.env)
    const key = await phone.createAccount()
    // 520 libros de ~2 KB: la página se corta por bytes (PULL_BYTES) antes que por número.
    const fat = (i: number): SyncRecord => ({ ...realBook(`b${i}`, 1000, i % 7), notes: 'n'.repeat(900) })
    let cursor = 0
    for (let start = 0; start < 520; ) {
      const batch = fullBatch((i) => fat(start + i))
      const r = await phone.sync(cursor, batch)
      expect(r.status).toBe(200)
      cursor = r.body.cursor
      start += batch.length
    }
    const laptop = new Device(t.env, 'l')
    expect((await laptop.loginWithKey(key)).status).toBe(200)
    const ms = await cpu(t, async () => {
      const r = await laptop.sync(0)
      expect(r.body.changes.length).toBeGreaterThan(250)
      expect(r.body.more).toBe(true)
    })
    console.log(`bajar página llena: ${ms.toFixed(1)} ms`)
    expect(ms).toBeLessThan(budgetMs)
  })

  it('cuentas, sesiones y passkeys', async () => {
    const t = timedEnv()
    const auth = new SoftAuthenticator()
    const phone = new Device(t.env)
    const key = await phone.createAccount()
    const results: Record<string, number> = {}
    let n = 0
    results['crear cuenta'] = await cpu(t, () => new Device(t.env, 'x', ORIGIN, `10.1.0.${++n}`).createAccount())
    results['entrar con la clave'] = await cpu(t, () => new Device(t.env, 'x', ORIGIN, `10.2.0.${++n}`).loginWithKey(key))
    results['código de vinculación'] = await cpu(t, () => phone.request('POST', '/api/link', {}))
    const opts = await phone.request<{ challengeId: string; options: { challenge: string; rp: { id?: string }; user: { id: string } } }>('POST', '/api/passkeys/register/options')
    const created = await auth.create(opts.body.options, ORIGIN)
    t.reset()
    let t0 = cpuNow()
    expect((await phone.request('POST', '/api/passkeys/register', { challengeId: opts.body.challengeId, response: created })).status).toBe(200)
    results['registrar passkey'] = cpuNow() - t0 - t.dbTime()
    const laptop = new Device(t.env, 'l')
    const lo = await laptop.request<{ challengeId: string; options: { challenge: string; rpId?: string } }>('POST', '/api/login/passkey/options')
    const assertion = await auth.get(lo.body.options, ORIGIN)
    t.reset()
    t0 = cpuNow()
    expect((await laptop.request('POST', '/api/login/passkey', { challengeId: lo.body.challengeId, response: assertion })).status).toBe(200)
    results['entrar con passkey'] = cpuNow() - t0 - t.dbTime()
    results['datos de la cuenta'] = await cpu(t, () => phone.request('GET', '/api/account'))
    console.log(Object.entries(results).map(([k, v]) => `${k}: ${v.toFixed(1)} ms`).join(' · '))
    for (const [what, ms] of Object.entries(results)) expect(ms, what).toBeLessThan(budgetMs)
  })
})

describe('CPU de traducir', () => {
  it('leer la ficha de obra más grande admitida y la respuesta de la IA queda muy por debajo', async () => {
    const work = JSON.stringify({
      key: '/works/OL1W',
      description: `${'A sentence of the synopsis. '.repeat(400)}\n\n${' '.repeat(5000)}([source][1])`,
      subjects: Array.from({ length: 5000 }, (_, i) => `subject number ${i}`),
    }).slice(0)
    expect(work.length).toBeGreaterThan(100_000)
    expect(work.length).toBeLessThan(256_000)
    vi.mocked(globalThis.fetch).mockImplementation(async () => new Response(work))
    const t = timedEnv()
    t.env.AI = {
      run: async () => ({ choices: [{ message: { content: 'Una frase de la sinopsis. '.repeat(130) }, finish_reason: 'stop' }] }),
    }
    let n = 0
    const ms = await cpu(t, () => new Device(t.env, 'x', ORIGIN, `10.3.0.${++n}`).request('POST', '/api/translate', { workId: 'OL1W' }))
    console.log(`traducir: ${ms.toFixed(1)} ms`)
    expect(ms).toBeLessThan(budgetMs)
  })
})
