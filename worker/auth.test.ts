import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { normalize } from '../src/sync/key'
import type { AccountInfo, LinkCode } from '../src/sync/protocol'
import { sha256 } from './crypto'
import { book, Device, FakeRateLimit, LOCAL_ORIGIN, makeEnv } from './test/helpers'

/** Siteverify simulado: responde `success` (y el host donde se resolvió) y guarda lo que se le mandó. */
function mockSiteverify(success = true, hostname: string | null = 'incipit.test'): { calls: URLSearchParams[] } {
  const calls: URLSearchParams[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    expect(String(input)).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify')
    calls.push(new URLSearchParams(String(init?.body)))
    return Response.json(hostname === null ? { success } : { success, hostname })
  })
  return { calls }
}

const KEY_FORMAT = /^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}-[0-9A-HJKMNP-TV-Z]{2}$/

beforeEach(() => {
  mockSiteverify(true)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('crear cuenta', () => {
  it('devuelve la clave, abre sesión y solo guarda su hash', async () => {
    const { env, db } = makeEnv()
    const phone = new Device(env)
    const r = await phone.request<{ key: string }>('POST', '/api/account', { turnstile: 'tok', device: 'iPhone · Safari' })
    expect(r.status).toBe(200)
    expect(r.body.key).toMatch(KEY_FORMAT)
    const [user] = db.rows<{ key_hash: string; seq: number }>('SELECT * FROM users')
    expect(user!.key_hash).toBe(await sha256(normalize(r.body.key)))
    expect(user!.seq).toBe(0)
    // La clave no está en ninguna tabla, ni con guiones ni sin ellos.
    const dump = JSON.stringify(db.rows('SELECT * FROM users').concat(db.rows('SELECT * FROM sessions')))
    expect(dump).not.toContain(r.body.key)
    expect(dump).not.toContain(normalize(r.body.key))
    const info = await phone.request<AccountInfo>('GET', '/api/account')
    expect(info.status).toBe(200)
    expect(info.body.devices).toEqual([expect.objectContaining({ device: 'iPhone · Safari', current: true })])
  })

  it('Turnstile: manda el secreto, el token y la IP a siteverify', async () => {
    const { calls } = mockSiteverify(true)
    const { env } = makeEnv()
    await new Device(env, 'x', undefined, '198.51.100.4').createAccount()
    expect(calls).toHaveLength(1)
    expect(Object.fromEntries(calls[0]!)).toEqual({ secret: 'secreto-de-prueba', response: 'token-de-prueba', remoteip: '198.51.100.4' })
  })

  it('Turnstile: un token rechazado o ausente no crea la cuenta', async () => {
    mockSiteverify(false)
    const { env, db } = makeEnv()
    const d = new Device(env)
    const r = await d.request('POST', '/api/account', { turnstile: 'malo' })
    expect(r).toMatchObject({ status: 403, body: { error: 'turnstile' } })
    const fetchSpy = vi.mocked(fetch)
    fetchSpy.mockClear()
    const r2 = await d.request('POST', '/api/account', {})
    expect(r2).toMatchObject({ status: 403, body: { error: 'turnstile' } })
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(db.rows('SELECT * FROM users')).toHaveLength(0)
    expect(d.cookies.size).toBe(0)
  })

  it('Turnstile: un token resuelto en otra web (otro hostname) no vale', async () => {
    const { env, db } = makeEnv()
    mockSiteverify(true, 'otra-web.example')
    expect(await new Device(env).request('POST', '/api/account', { turnstile: 'tok' })).toMatchObject({ status: 403, body: { error: 'turnstile' } })
    mockSiteverify(true, null)
    expect(await new Device(env).request('POST', '/api/account', { turnstile: 'tok' })).toMatchObject({ status: 403, body: { error: 'turnstile' } })
    expect(db.rows('SELECT * FROM users')).toHaveLength(0)
    // Con el host de la petición, sí.
    mockSiteverify(true, 'incipit.test')
    expect((await new Device(env).request('POST', '/api/account', { turnstile: 'tok' })).status).toBe(200)
  })

  it('Turnstile: falla cerrado sin secreto o si siteverify no responde', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { env, db } = makeEnv({ TURNSTILE_SECRET: undefined })
    const r = await new Device(env).request('POST', '/api/account', { turnstile: 'tok' })
    expect(r).toMatchObject({ status: 500, body: { error: 'server' } })
    vi.mocked(fetch).mockRejectedValue(new Error('sin red'))
    const { env: env2 } = makeEnv()
    const r2 = await new Device(env2).request('POST', '/api/account', { turnstile: 'tok' })
    expect(r2).toMatchObject({ status: 500, body: { error: 'server' } })
    expect(db.rows('SELECT * FROM users')).toHaveLength(0)
  })

  it('Turnstile: `local-bypass` solo se salta la verificación en localhost', async () => {
    mockSiteverify(false)
    const { env } = makeEnv({ TURNSTILE_SECRET: 'local-bypass' })
    const local = await new Device(env, 'x', LOCAL_ORIGIN).request('POST', '/api/account', {})
    expect(local.status).toBe(200)
    const loopback = await new Device(env, 'x', 'http://127.0.0.1:5173').request('POST', '/api/account', {})
    expect(loopback.status).toBe(200)
    expect(fetch).not.toHaveBeenCalled()
    // En cualquier otro host se verifica de verdad (y aquí siteverify dice que no),
    // también por http con la IP de la red local.
    const remote = await new Device(env).request('POST', '/api/account', { turnstile: 'tok' })
    expect(remote).toMatchObject({ status: 403, body: { error: 'turnstile' } })
    const lan = await new Device(env, 'x', 'http://192.168.1.20:5173').request('POST', '/api/account', { turnstile: 'tok' })
    expect(lan).toMatchObject({ status: 403, body: { error: 'turnstile' } })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('cookies de sesión', () => {
  it('en https: __Host-incipit HttpOnly y Secure, y la compañera sin HttpOnly', async () => {
    const { env, db } = makeEnv()
    const d = new Device(env)
    const r = await d.request('POST', '/api/account', { turnstile: 'tok' })
    expect(r.setCookies).toHaveLength(2)
    const [session, linked] = r.setCookies
    expect(session).toMatch(/^__Host-incipit=[A-Za-z0-9_-]{43}; HttpOnly; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/)
    expect(linked).toBe('incipit_linked=1; Path=/; Max-Age=31536000; SameSite=Lax; Secure')
    // En D1 solo está el hash del token.
    const token = d.cookies.get('__Host-incipit')!
    const [row] = db.rows<{ id: string }>('SELECT id FROM sessions')
    expect(row!.id).toBe(await sha256(token))
    expect(JSON.stringify(db.rows('SELECT * FROM sessions'))).not.toContain(token)
  })

  it('en http (localhost o la IP de la red local): se llama incipit y no lleva Secure', async () => {
    const { env } = makeEnv({ TURNSTILE_SECRET: 'local-bypass' })
    const r = await new Device(env, 'x', LOCAL_ORIGIN).request('POST', '/api/account', {})
    expect(r.setCookies[0]).toMatch(/^incipit=[A-Za-z0-9_-]{43}; HttpOnly; Path=\/; Max-Age=31536000; SameSite=Lax$/)
    expect(r.setCookies[1]).toBe('incipit_linked=1; Path=/; Max-Age=31536000; SameSite=Lax')
    // Desde el móvil, con la IP del ordenador: se entra con la clave y la sesión funciona.
    const key = r.body as { key: string }
    const phone = new Device(env, 'móvil', 'http://192.168.1.20:5173')
    const login = await phone.loginWithKey(key.key)
    expect(login.status).toBe(200)
    expect(login.setCookies[0]).toMatch(/^incipit=[A-Za-z0-9_-]{43}; HttpOnly; Path=\/; Max-Age=31536000; SameSite=Lax$/)
    expect((await phone.request('GET', '/api/account')).status).toBe(200)
  })

  it('la cookie de localhost no vale en https (ni al revés)', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    const token = d.cookies.get('__Host-incipit')!
    const other = new Device(env)
    other.cookies.set('incipit', token)
    expect((await other.request('GET', '/api/account')).status).toBe(401)
  })

  it('last_seen y las cookies se renuevan como mucho una vez al día', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-23T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env, db } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    vi.setSystemTime(t0 + 60 * 60 * 1000)
    const soon = await d.request('GET', '/api/account')
    expect(soon.setCookies).toEqual([])
    expect(db.rows<{ last_seen: number }>('SELECT last_seen FROM sessions')[0]!.last_seen).toBe(t0)
    vi.setSystemTime(t0 + 25 * 60 * 60 * 1000)
    const later = await d.request('GET', '/api/account')
    expect(later.setCookies).toHaveLength(2)
    expect(later.setCookies[0]).toContain(`__Host-incipit=${d.cookies.get('__Host-incipit')}`)
    expect(db.rows<{ last_seen: number }>('SELECT last_seen FROM sessions')[0]!.last_seen).toBe(t0 + 25 * 60 * 60 * 1000)
  })

  it('una sesión sin usar en más de un año caduca y se borran las cookies', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-01-01T00:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env, db } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    vi.setSystemTime(t0 + 366 * 24 * 60 * 60 * 1000)
    const r = await d.request('GET', '/api/account')
    expect(r).toMatchObject({ status: 401, body: { error: 'unauthorized' } })
    expect(r.setCookies.every((c) => c.includes('Max-Age=0'))).toBe(true)
    expect(d.cookies.size).toBe(0)
    expect(db.rows('SELECT * FROM sessions')).toHaveLength(0)
  })

  it('el nombre del dispositivo se limpia y se recorta a 60 caracteres', async () => {
    const { env, db } = makeEnv()
    await new Device(env).request('POST', '/api/account', { turnstile: 't', device: `  Móvil\n${'é'.repeat(80)}  ` })
    const [s] = db.rows<{ device: string }>('SELECT device FROM sessions')
    expect([...s!.device]).toHaveLength(60)
    expect(s!.device.startsWith('Móvil é')).toBe(true)
  })
})

describe('entrar con la clave', () => {
  it('acepta minúsculas, espacios y la confusión O/0 e I/L/1', async () => {
    const { env } = makeEnv()
    const key = await new Device(env).createAccount()
    const messy = `  ${key.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o').replace(/1/g, 'l')} `
    const laptop = new Device(env, 'Mac · Firefox')
    const r = await laptop.loginWithKey(messy)
    expect(r).toMatchObject({ status: 200, body: { ok: true } })
    const info = await laptop.request<AccountInfo>('GET', '/api/account')
    expect(info.body.devices.map((x) => [x.device, x.current])).toEqual([
      ['Pixel · Chrome', false],
      ['Mac · Firefox', true],
    ])
  })

  it('una clave que no existe o mal formada da invalidKey', async () => {
    const { env } = makeEnv()
    await new Device(env).createAccount()
    const d = new Device(env)
    expect(await d.loginWithKey('0000-0000-0000-0000-0000-0000-00')).toMatchObject({ status: 401, body: { error: 'invalidKey' } })
    expect(await d.loginWithKey('corta')).toMatchObject({ status: 401, body: { error: 'invalidKey' } })
    expect(await d.request('POST', '/api/login/key', { key: 42 })).toMatchObject({ status: 401, body: { error: 'invalidKey' } })
    expect(d.cookies.size).toBe(0)
  })
})

describe('código de vinculación', () => {
  it('crea un código de 10 minutos que se canjea una sola vez', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-23T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env, db } = makeEnv()
    const phone = new Device(env)
    await phone.createAccount()
    const r = await phone.request<LinkCode>('POST', '/api/link')
    expect(r.status).toBe(200)
    expect(r.body.code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(r.body.expiresAt).toBe(t0 + 10 * 60 * 1000)
    // En D1 solo el hash del código.
    expect(db.rows<{ id: string }>('SELECT id FROM link_codes')[0]!.id).toBe(await sha256(normalize(r.body.code)))

    const tablet = new Device(env, 'iPad · Safari')
    const ok = await tablet.request('POST', '/api/login/link', { code: r.body.code.toLowerCase().replace('-', ' '), device: tablet.name })
    expect(ok).toMatchObject({ status: 200, body: { ok: true } })
    expect((await tablet.request('GET', '/api/account')).status).toBe(200)
    const again = await new Device(env).request('POST', '/api/login/link', { code: r.body.code })
    expect(again).toMatchObject({ status: 401, body: { error: 'invalidCode' } })
    expect(db.rows('SELECT * FROM link_codes')).toHaveLength(0)
  })

  it('caduca a los 10 minutos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-23T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env } = makeEnv()
    const phone = new Device(env)
    await phone.createAccount()
    const { body } = await phone.request<LinkCode>('POST', '/api/link')
    vi.setSystemTime(t0 + 10 * 60 * 1000 + 1)
    const r = await new Device(env).request('POST', '/api/login/link', { code: body.code })
    expect(r).toMatchObject({ status: 401, body: { error: 'invalidCode' } })
  })

  it('pedir un código necesita sesión; un código mal formado no vale', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    expect(await d.request('POST', '/api/link')).toMatchObject({ status: 401, body: { error: 'unauthorized' } })
    expect(await d.request('POST', '/api/login/link', { code: 'ABC' })).toMatchObject({ status: 401, body: { error: 'invalidCode' } })
  })

  it('crear un código borra los caducados', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-23T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env, db } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    await d.request('POST', '/api/link')
    vi.setSystemTime(t0 + 11 * 60 * 1000)
    await d.request('POST', '/api/link')
    expect(db.rows('SELECT * FROM link_codes')).toHaveLength(1)
  })
})

describe('la cuenta', () => {
  it('GET /api/account: alta, huella de la clave, dispositivos, passkeys y registros', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-23T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env, db } = makeEnv()
    const phone = new Device(env, 'iPhone · Safari')
    const key = await phone.createAccount()
    await phone.sync(0, [book('b1', { title: 'Nada' }, t0), book('b2', { title: 'Dune' }, t0)])
    vi.setSystemTime(t0 + 1000)
    const mac = new Device(env, 'Mac · Firefox')
    await mac.loginWithKey(key)
    const { status, body } = await mac.request<AccountInfo>('GET', '/api/account')
    expect(status).toBe(200)
    expect(body).toEqual({
      createdAt: t0,
      keyId: (await sha256(normalize(key))).slice(0, 12),
      devices: [
        { id: expect.any(String), device: 'iPhone · Safari', createdAt: t0, lastSeen: t0, current: false },
        { id: expect.any(String), device: 'Mac · Firefox', createdAt: t0 + 1000, lastSeen: t0 + 1000, current: true },
      ],
      passkeys: [],
      records: 2,
    })
    expect(body.keyId).toMatch(/^[0-9a-f]{12}$/)
    // Los ids de los dispositivos no son el hash del token (que es el id en D1) ni el token.
    const stored = db.rows<{ id: string }>('SELECT id FROM sessions').map((s) => s.id)
    const tokens = [phone.cookies.get('__Host-incipit'), mac.cookies.get('__Host-incipit')]
    for (const dev of body.devices) {
      expect(stored).not.toContain(dev.id)
      expect(tokens).not.toContain(dev.id)
      for (const s of stored) expect(s.startsWith(dev.id)).toBe(false)
    }
  })

  it('clave nueva: la anterior deja de valer y keyId cambia', async () => {
    const { env } = makeEnv()
    const phone = new Device(env)
    const oldKey = await phone.createAccount()
    const before = (await phone.request<AccountInfo>('GET', '/api/account')).body.keyId
    const r = await phone.request<{ key: string }>('POST', '/api/account/key')
    expect(r.status).toBe(200)
    expect(r.body.key).toMatch(KEY_FORMAT)
    expect(r.body.key).not.toBe(oldKey)
    const after = (await phone.request<AccountInfo>('GET', '/api/account')).body.keyId
    expect(after).not.toBe(before)
    expect(after).toBe((await sha256(normalize(r.body.key))).slice(0, 12))
    expect(before).toBe((await sha256(normalize(oldKey))).slice(0, 12))
    expect((await new Device(env).loginWithKey(oldKey)).status).toBe(401)
    expect((await new Device(env).loginWithKey(r.body.key)).status).toBe(200)
    // La sesión que la pidió sigue abierta.
    expect((await phone.request('GET', '/api/account')).status).toBe(200)
  })

  it('cerrar sesión borra la sesión y las cookies', async () => {
    const { env, db } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    const r = await d.request('POST', '/api/logout')
    expect(r).toMatchObject({ status: 200, body: { ok: true } })
    expect(r.setCookies).toEqual([
      '__Host-incipit=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax; Secure',
      'incipit_linked=; Path=/; Max-Age=0; SameSite=Lax; Secure',
    ])
    expect(db.rows('SELECT * FROM sessions')).toHaveLength(0)
    expect((await d.request('GET', '/api/account')).status).toBe(401)
  })

  it('desvincular otro dispositivo: pierde la sesión y su próxima petición borra sus cookies', async () => {
    const { env } = makeEnv()
    const phone = new Device(env)
    const key = await phone.createAccount()
    const mac = new Device(env, 'Mac · Firefox')
    await mac.loginWithKey(key)
    const { body } = await phone.request<AccountInfo>('GET', '/api/account')
    const target = body.devices.find((x) => !x.current)!
    const r = await phone.request('DELETE', `/api/sessions/${target.id}`)
    expect(r).toMatchObject({ status: 200, body: { ok: true } })
    expect(r.setCookies).toEqual([])
    const gone = await mac.request('GET', '/api/account')
    expect(gone).toMatchObject({ status: 401, body: { error: 'unauthorized' } })
    expect(mac.cookies.size).toBe(0)
    expect((await phone.request('GET', '/api/account')).status).toBe(200)
    expect(await phone.request('DELETE', `/api/sessions/${target.id}`)).toMatchObject({ status: 404, body: { error: 'notFound' } })
  })

  it('no se puede desvincular una sesión de otra cuenta', async () => {
    const { env } = makeEnv()
    const alice = new Device(env)
    await alice.createAccount()
    const bob = new Device(env)
    await bob.createAccount()
    const bobId = (await bob.request<AccountInfo>('GET', '/api/account')).body.devices[0]!.id
    expect((await alice.request('DELETE', `/api/sessions/${bobId}`)).status).toBe(404)
    expect((await bob.request('GET', '/api/account')).status).toBe(200)
  })

  it('borrar la cuenta no deja nada suyo en ninguna tabla y no toca otras cuentas', async () => {
    const { env, db } = makeEnv()
    const alice = new Device(env)
    const aliceKey = await alice.createAccount()
    await new Device(env).loginWithKey(aliceKey)
    await alice.sync(0, [book('b1', { title: 'Nada' }, 1000), { kind: 'settings', id: 'app', data: { id: 'app', theme: 'dark', updatedAt: 1, clocks: { theme: 1 } } }])
    await alice.request('POST', '/api/link')
    await alice.request('POST', '/api/passkeys/register/options')
    const bob = new Device(env)
    const bobKey = await bob.createAccount()
    await bob.sync(0, [book('b1', { title: 'Nada' }, 1000)])
    await bob.request('POST', '/api/link')
    const aliceId = db.rows<{ id: string }>('SELECT id FROM users WHERE key_hash = ?', await sha256(normalize(aliceKey)))[0]!.id

    const r = await alice.request('DELETE', '/api/account')
    expect(r).toMatchObject({ status: 200, body: { ok: true } })
    expect(r.setCookies.every((c) => c.includes('Max-Age=0'))).toBe(true)
    for (const table of ['records', 'sessions', 'passkeys', 'challenges', 'link_codes']) {
      expect(db.rows(`SELECT * FROM ${table} WHERE user_id = ?`, aliceId)).toEqual([])
    }
    expect(db.rows('SELECT * FROM users WHERE id = ?', aliceId)).toEqual([])
    expect((await alice.request('GET', '/api/account')).status).toBe(401)
    expect((await new Device(env).loginWithKey(aliceKey)).status).toBe(401)
    // Bob sigue igual.
    expect((await bob.request<AccountInfo>('GET', '/api/account')).body.records).toBe(1)
    expect(db.rows('SELECT * FROM link_codes')).toHaveLength(1)
    expect((await new Device(env).loginWithKey(bobKey)).status).toBe(200)
  })
})

describe('protección', () => {
  it('lo que no es GET necesita Content-Type JSON y, si llega Origin, el propio', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    const noType = await d.request('POST', '/api/link', undefined, { headers: { 'Content-Type': '' } })
    expect(noType).toMatchObject({ status: 403, body: { error: 'badOrigin' } })
    const form = await d.request('POST', '/api/link', undefined, { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
    expect(form.status).toBe(403)
    const text = await d.request('POST', '/api/link', undefined, { headers: { 'Content-Type': 'text/plain' } })
    expect(text.status).toBe(403)
    const evil = await d.request('POST', '/api/link', undefined, { headers: { Origin: 'https://malo.example' } })
    expect(evil).toMatchObject({ status: 403, body: { error: 'badOrigin' } })
    const nullOrigin = await d.request('DELETE', '/api/account', undefined, { headers: { Origin: 'null' } })
    expect(nullOrigin.status).toBe(403)
    const deleteNoType = await d.request('DELETE', '/api/account', undefined, { headers: { 'Content-Type': '' } })
    expect(deleteNoType.status).toBe(403)
    // Sin Origin (algunos navegadores no lo mandan en peticiones del mismo origen) y con charset: vale.
    const noOrigin = await d.request('POST', '/api/link', undefined, { headers: { Origin: '', 'Content-Type': 'application/json; charset=utf-8' } })
    expect(noOrigin.status).toBe(200)
    // GET no necesita nada.
    expect((await d.request('GET', '/api/account')).status).toBe(200)
  })

  it('cuerpos: más del tope (LIMITS.requestBytes) → 413; JSON roto o que no es un objeto → 400', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    const big = JSON.stringify({ cursor: 0, changes: [], pad: 'x'.repeat(1_000_001) })
    expect(await d.request('POST', '/api/sync', undefined, { raw: big })).toMatchObject({ status: 413, body: { error: 'tooLarge' } })
    // Aunque no diga su tamaño (cuerpo por partes).
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        for (let i = 0; i < 11; i++) c.enqueue(new Uint8Array(100_000).fill(32))
        c.close()
      },
    })
    const chunked = await d.request('POST', '/api/sync', undefined, { raw: stream, headers: {} })
    expect(chunked).toMatchObject({ status: 413, body: { error: 'tooLarge' } })
    expect(await d.request('POST', '/api/sync', undefined, { raw: '{"cursor":' })).toMatchObject({ status: 400, body: { error: 'badRequest' } })
    expect(await d.request('POST', '/api/sync', undefined, { raw: '[1,2]' })).toMatchObject({ status: 400, body: { error: 'badRequest' } })
  })

  it('rutas desconocidas o con otro método: 404 notFound', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    expect(await d.request('GET', '/api/nada')).toMatchObject({ status: 404, body: { error: 'notFound' } })
    expect(await d.request('GET', '/api/sync')).toMatchObject({ status: 404, body: { error: 'notFound' } })
    expect(await d.request('PUT', '/api/account', {})).toMatchObject({ status: 404, body: { error: 'notFound' } })
    expect(await d.request('DELETE', '/api/sessions/a/b')).toMatchObject({ status: 404 })
  })

  it('todas las respuestas llevan Cache-Control: no-store', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    const responses = [await d.request('GET', '/api/nada'), await d.request('GET', '/api/account'), await d.request('POST', '/api/account', { turnstile: 't' })]
    for (const r of responses) {
      expect(r.res.headers.get('Cache-Control')).toBe('no-store')
      expect(r.res.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    }
  })

  it('límite de peticiones: 10 por minuto y por IP para entrar; por usuario para el resto', async () => {
    const auth = new FakeRateLimit(10)
    const api = new FakeRateLimit(120)
    const { env } = makeEnv({ AUTH_LIMIT: auth as unknown as RateLimit, API_LIMIT: api as unknown as RateLimit })
    const owner = new Device(env, 'x', undefined, '192.0.2.1')
    const key = await owner.createAccount()
    const attacker = new Device(env, 'y', undefined, '192.0.2.66')
    for (let i = 0; i < 10; i++) expect((await attacker.loginWithKey('0000-0000-0000-0000-0000-0000-00')).status).toBe(401)
    expect(await attacker.loginWithKey(key)).toMatchObject({ status: 429, body: { error: 'tooMany' } })
    expect(await attacker.request('POST', '/api/login/link', { code: '0000-0000' })).toMatchObject({ status: 429 })
    expect(await attacker.request('POST', '/api/login/passkey/options')).toMatchObject({ status: 429 })
    // Otra IP sigue pudiendo.
    expect((await new Device(env, 'z', undefined, '192.0.2.2').loginWithKey(key)).status).toBe(200)
    // El resto, por usuario.
    await owner.request('GET', '/api/account')
    const userId = [...api.counts.keys()][0]!
    expect(api.counts.get(userId)).toBe(1)
    api.counts.set(userId, 120)
    expect(await owner.request('GET', '/api/account')).toMatchObject({ status: 429, body: { error: 'tooMany' } })
  })

  it('un fallo inesperado da 500 server sin detalles', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { env, db } = makeEnv()
    const d = new Device(env)
    await d.createAccount()
    db.sqlite.exec('DROP TABLE records')
    const r = await d.sync(0, [book('b1', { title: 'x' }, 1)])
    expect(r).toMatchObject({ status: 500, body: { error: 'server' } })
  })

  it('el esquema se crea una vez y es idempotente', async () => {
    const { env, db } = makeEnv()
    await new Device(env).request('GET', '/api/account')
    const tables = db.rows<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`).map((t) => t.name)
    expect(tables).toEqual(['challenges', 'link_codes', 'meta', 'passkeys', 'records', 'sessions', 'users'])
    const triggers = db.rows<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name`).map((t) => t.name)
    expect(triggers).toEqual(['records_bytes_delete', 'records_bytes_insert', 'records_bytes_update'])
    expect(db.rows('SELECT * FROM meta')).toEqual([{ key: 'schema', value: '1' }])
    const before = db.queries
    await new Device(env).request('GET', '/api/account')
    // Sin cookie: no hace ninguna consulta (ni la del esquema, ya comprobado).
    expect(db.queries).toBe(before)
  })
})
