/**
 * Casos límite del Worker que no cubren las otras pruebas: la bajada partida por
 * tamaño, cookies y cuerpos raros, quitar la propia sesión y Turnstile caído.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIMITS, type WireRecord } from '../src/sync/protocol'
import { PULL_BYTES } from './sync'
import { book, Device, makeEnv } from './test/helpers'

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true, hostname: 'incipit.test' }))
})
afterEach(() => vi.restoreAllMocks())

async function twoDevices() {
  const { env, db } = makeEnv()
  const phone = new Device(env, 'iPhone · Safari')
  const key = await phone.createAccount()
  const laptop = new Device(env, 'Mac · Firefox')
  await laptop.loginWithKey(key)
  return { env, db, phone, laptop }
}

describe('bajar por tamaño', () => {
  it('con registros grandes, cada página para hacia los 600 KB (`more`) y el cursor sigue sin perder ni repetir nada', async () => {
    const { phone, laptop } = await twoDevices()
    // 25 libros de ~60 KB (cada uno en su petición: el cuerpo admite 96 KB).
    const notes = 'n'.repeat(60_000)
    for (let i = 0; i < 25; i++) expect((await phone.sync(0, [book(`b${i}`, { title: `Libro ${i}`, notes }, 1000 + i)])).status).toBe(200)
    const seen: string[] = []
    let cursor = 0
    let pages = 0
    for (;;) {
      const r = await laptop.sync(cursor)
      expect(r.status).toBe(200)
      pages++
      const bytes = r.body.changes.reduce((n, c) => n + JSON.stringify(c.data).length, 0)
      // Como mucho el tope más el registro con el que lo pasa.
      expect(bytes).toBeLessThan(PULL_BYTES + LIMITS.recordBytes)
      seen.push(...r.body.changes.map((c) => c.id))
      expect(r.body.cursor).toBeGreaterThan(cursor)
      cursor = r.body.cursor
      if (!r.body.more) break
      expect(pages).toBeLessThan(10)
    }
    expect(pages).toBeGreaterThanOrEqual(3)
    expect(seen.sort()).toEqual(Array.from({ length: 25 }, (_, i) => `b${i}`).sort())
    // Y nada más que bajar.
    expect((await laptop.sync(cursor)).body).toMatchObject({ changes: [], more: false })
  })
})

describe('cookies y sesiones', () => {
  it('una cookie de sesión con un token absurdo (más de 64 caracteres): 401 y se borran las cookies', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    d.cookies.set('__Host-incipit', 'x'.repeat(65))
    d.cookies.set('incipit_linked', '1')
    const r = await d.sync(0)
    expect(r.status).toBe(401)
    expect(r.setCookies.some((c) => c.startsWith('__Host-incipit=;') && c.includes('Max-Age=0'))).toBe(true)
    expect(d.cookies.has('incipit_linked')).toBe(false)
  })

  it('si solo queda la cookie compañera (sin sesión), el 401 la borra: la app no intenta vincularse en cada arranque', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    d.cookies.set('incipit_linked', '1')
    const r = await d.sync(0)
    expect(r.status).toBe(401)
    expect(r.setCookies.some((c) => c.startsWith('incipit_linked=;') && c.includes('Max-Age=0'))).toBe(true)
    expect(d.cookies.has('incipit_linked')).toBe(false)
    // Sin ninguna cookie, el 401 no pone cabeceras de más.
    const clean = await new Device(env).sync(0)
    expect(clean.status).toBe(401)
    expect(clean.setCookies).toEqual([])
  })

  it('una cabecera Cookie con trozos sin «=» no rompe nada', async () => {
    const { phone } = await twoDevices()
    const token = phone.cookies.get('__Host-incipit')!
    const r = await phone.request('POST', '/api/sync', { cursor: 0, changes: [] }, { headers: { Cookie: `basura; ;=; __Host-incipit=${token}; otra` } })
    expect(r.status).toBe(200)
  })

  it('quitar la propia sesión desde la lista es como desvincular: borra las cookies y la siguiente petición da 401', async () => {
    const { phone, laptop } = await twoDevices()
    const info = await laptop.request<{ devices: { id: string; current: boolean }[] }>('GET', '/api/account')
    const mine = info.body.devices.find((d) => d.current)!
    const r = await laptop.request('DELETE', `/api/sessions/${encodeURIComponent(mine.id)}`)
    expect(r.status).toBe(200)
    expect(r.setCookies.some((c) => c.startsWith('__Host-incipit=;') && c.includes('Max-Age=0'))).toBe(true)
    expect((await laptop.sync(0)).status).toBe(401)
    expect((await phone.sync(0)).status).toBe(200)
  })

  it('una ruta con un parámetro mal codificado da 404, no 500', async () => {
    const { phone } = await twoDevices()
    expect((await phone.request('DELETE', '/api/sessions/%ZZ')).status).toBe(404)
    expect((await phone.request('DELETE', '/api/passkeys/%E0%A4%A')).status).toBe(404)
  })
})

describe('cuerpos de las peticiones', () => {
  it('si declara más de lo admitido, 413 sin leerlo; un cuerpo vacío cuenta como {}', async () => {
    const { phone } = await twoDevices()
    const r = await phone.request('POST', '/api/sync', { cursor: 0, changes: [] }, { headers: { 'Content-Length': String(LIMITS.requestBytes + 1) } })
    expect(r).toMatchObject({ status: 413, body: { error: 'tooLarge' } })
    // Un cuerpo que no acaba nunca y pasa del tope: se corta en cuanto lo pasa.
    let pulled = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++
        c.enqueue(new Uint8Array(16_384).fill(32))
      },
    })
    const big = await phone.request('POST', '/api/sync', undefined, { raw: endless })
    expect(big).toMatchObject({ status: 413, body: { error: 'tooLarge' } })
    expect(pulled).toBeLessThan(LIMITS.requestBytes / 16_384 + 3)
    // Vacío: cerrar sesión no necesita cuerpo.
    expect((await phone.request('POST', '/api/logout', undefined, { raw: '' })).status).toBe(200)
  })

  it('un cambio que no es un objeto: 400', async () => {
    const { phone } = await twoDevices()
    for (const bad of [null, 'texto', 7, []]) {
      const r = await phone.request('POST', '/api/sync', { cursor: 0, changes: [bad] })
      expect(r, JSON.stringify(bad)).toMatchObject({ status: 400, body: { error: 'badRequest' } })
    }
    const r = await phone.request('POST', '/api/sync', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: [] } as unknown as WireRecord] })
    expect(r.status).toBe(400)
  })
})

describe('Turnstile caído', () => {
  it('si siteverify responde con error, no se crea la cuenta', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.mocked(fetch).mockResolvedValue(new Response('mal', { status: 500 }))
    const { env, db } = makeEnv()
    const r = await new Device(env).request('POST', '/api/account', { turnstile: 'tok' })
    expect(r.status).toBeGreaterThanOrEqual(400)
    expect(db.rows('SELECT * FROM users')).toHaveLength(0)
  })
})

describe('esquema de D1', () => {
  it('si crearlo falla (D1 ocupada al arrancar), esa petición da error y la siguiente lo vuelve a intentar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { env, db } = makeEnv()
    const real = env.DB
    let failNext = true
    // La misma base (el esquema se recuerda por base): solo falla el primer batch.
    const flaky = new Proxy(real, {
      get(target, prop, recv) {
        if (prop === 'batch' && failNext) {
          return async () => {
            failNext = false
            throw new Error('D1_ERROR: D1 DB is overloaded. Too many requests queued.')
          }
        }
        return Reflect.get(target, prop, recv)
      },
    })
    env.DB = flaky
    const d = new Device(env)
    const first = await d.request('POST', '/api/account', { turnstile: 'tok' })
    expect(first).toMatchObject({ status: 503, body: { error: 'busy' } })
    expect(await d.createAccount()).toMatch(/^[0-9A-Z-]+$/)
    expect(db.rows('SELECT * FROM meta')).toEqual([{ key: 'schema', value: '1' }])
  })
})

describe('dispositivos (lo que consulta el QR)', () => {
  it('GET /api/devices: los dispositivos, como en /api/account, sin contar los registros', async () => {
    const { phone, laptop, db } = await twoDevices()
    await phone.sync(0, Array.from({ length: 5 }, (_, i) => book(`b${i}`, { title: 't' }, 1)))
    const full = await phone.request<{ devices: unknown[] }>('GET', '/api/account')
    const sql = vi.spyOn(db, 'execute')
    const r = await phone.request<{ devices: { current: boolean }[] }>('GET', '/api/devices')
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ devices: full.body.devices })
    expect(r.body.devices.filter((d) => d.current)).toHaveLength(1)
    expect(sql.mock.calls.map((c) => c[0]).join(' ')).not.toMatch(/COUNT|records/i)
    expect((await new Device(laptop.env).request('GET', '/api/devices')).status).toBe(401)
  })
})
