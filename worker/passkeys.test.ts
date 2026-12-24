import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountInfo } from '../src/sync/protocol'
import { SoftAuthenticator } from './test/authenticator'
import { Device, makeEnv, ORIGIN } from './test/helpers'

interface Options {
  challengeId: string
  options: {
    challenge: string
    rp: { id: string; name: string }
    user: { id: string; name: string; displayName: string }
    rpId?: string
    excludeCredentials?: { id: string }[]
    allowCredentials?: unknown[]
    authenticatorSelection?: { residentKey?: string; userVerification?: string }
    attestation?: string
  }
}

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true, hostname: 'incipit.test' }))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

/** Cuenta con un dispositivo que registra una passkey en `auth`. */
async function withPasskey(auth = new SoftAuthenticator()) {
  const { env, db } = makeEnv()
  const phone = new Device(env, 'iPhone · Safari')
  await phone.createAccount()
  const opts = await phone.request<Options>('POST', '/api/passkeys/register/options')
  expect(opts.status).toBe(200)
  const response = await auth.create(opts.body.options, ORIGIN)
  const reg = await phone.request<{ id: string }>('POST', '/api/passkeys/register', { challengeId: opts.body.challengeId, response, device: 'iCloud' })
  expect(reg).toMatchObject({ status: 200, body: { id: auth.id } })
  return { env, db, phone, auth }
}

async function loginOptions(d: Device): Promise<Options> {
  const r = await d.request<Options>('POST', '/api/login/passkey/options')
  expect(r.status).toBe(200)
  return r.body
}

describe('passkeys', () => {
  it('opciones de registro: anónimas, detectables, sin atestación y con el dominio de la app', async () => {
    const { env } = makeEnv()
    const phone = new Device(env)
    await phone.createAccount()
    const { body } = await phone.request<Options>('POST', '/api/passkeys/register/options')
    expect(body.challengeId).toBe(body.options.challenge)
    expect(body.options.rp).toEqual({ id: 'incipit.test', name: 'Incipit' })
    expect(body.options.user.name).toBe('Biblioteca de Incipit')
    expect(body.options.user.displayName).toBe('Biblioteca de Incipit')
    expect(body.options.attestation).toBe('none')
    expect(body.options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'preferred' })
    expect(body.options.excludeCredentials).toEqual([])
    expect(await new Device(env).request('POST', '/api/passkeys/register/options')).toMatchObject({ status: 401 })
  })

  it('registrar y entrar en otro dispositivo sin escribir nada', async () => {
    const { db, env, auth } = await withPasskey()
    const [row] = db.rows<{ id: string; counter: number; transports: string; device: string; public_key: Uint8Array }>('SELECT * FROM passkeys')
    expect(row).toMatchObject({ id: auth.id, counter: 0, transports: '["internal","hybrid"]', device: 'iCloud' })
    expect(row!.public_key).toBeInstanceOf(Uint8Array)

    const laptop = new Device(env, 'Mac · Safari')
    const opts = await loginOptions(laptop)
    expect(opts.options.allowCredentials).toEqual([])
    expect(opts.options.rpId).toBe('incipit.test')
    const response = await auth.get(opts.options, ORIGIN)
    const r = await laptop.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response, device: laptop.name })
    expect(r).toMatchObject({ status: 200, body: { ok: true } })
    expect(laptop.cookies.has('__Host-incipit')).toBe(true)
    const info = await laptop.request<AccountInfo>('GET', '/api/account')
    expect(info.body.devices.map((d) => d.device)).toEqual(['iPhone · Safari', 'Mac · Safari'])
    expect(info.body.passkeys).toEqual([{ id: auth.id, device: 'iCloud', createdAt: expect.any(Number), lastUsed: expect.any(Number) }])
    expect(db.rows<{ counter: number }>('SELECT counter FROM passkeys')[0]!.counter).toBe(1)
    // El reto se gastó.
    expect(db.rows('SELECT * FROM challenges')).toEqual([])
  })

  it('el mismo autenticador no se registra dos veces (excludeCredentials)', async () => {
    const { phone, auth } = await withPasskey()
    const { body } = await phone.request<Options>('POST', '/api/passkeys/register/options')
    expect(body.options.excludeCredentials?.map((c) => c.id)).toEqual([auth.id])
    const response = await auth.create(body.options, ORIGIN)
    const r = await phone.request('POST', '/api/passkeys/register', { challengeId: body.challengeId, response })
    expect(r).toMatchObject({ status: 400, body: { error: 'passkey' } })
  })

  it('una aserción con otro reto, otro origen u otro rpId no vale', async () => {
    const { env, auth } = await withPasskey()
    const d = new Device(env)
    for (const tamper of [{ challenge: 'b3RybyByZXRv' }, { origin: 'https://malo.example' }, { rpId: 'malo.example' }]) {
      const opts = await loginOptions(d)
      const response = await auth.get(opts.options, ORIGIN, tamper)
      const r = await d.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response })
      expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
    }
    expect(d.cookies.size).toBe(0)
  })

  it('una credencial que no es de la cuenta (u otra clave) no vale', async () => {
    const { env, auth } = await withPasskey()
    const d = new Device(env)
    // Un autenticador que nadie registró.
    const stranger = new SoftAuthenticator()
    let opts = await loginOptions(d)
    let r = await d.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response: await stranger.get(opts.options, ORIGIN) })
    expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
    // Con el id de la credencial buena pero firmada con otra clave.
    opts = await loginOptions(d)
    const forged = await stranger.get(opts.options, ORIGIN)
    forged.id = auth.id
    forged.rawId = auth.id
    r = await d.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response: forged })
    expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
    // Con un userHandle que no es el del dueño.
    opts = await loginOptions(d)
    const wrongUser = await auth.get(opts.options, ORIGIN)
    ;(wrongUser.response as Record<string, unknown>).userHandle = 'b3RybyB1c3Vhcmlv'
    r = await d.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response: wrongUser })
    expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
  })

  it('cada reto sirve una vez y caduca a los 5 minutos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const t0 = new Date('2026-12-23T10:00:00Z').getTime()
    vi.setSystemTime(t0)
    const { env, auth } = await withPasskey()
    const d = new Device(env)
    const opts = await loginOptions(d)
    const response = await auth.get(opts.options, ORIGIN)
    expect((await d.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response })).status).toBe(200)
    const replay = await new Device(env).request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response })
    expect(replay).toMatchObject({ status: 401, body: { error: 'passkey' } })

    const late = await loginOptions(d)
    vi.setSystemTime(t0 + 5 * 60 * 1000 + 1)
    const r = await d.request('POST', '/api/login/passkey', { challengeId: late.challengeId, response: await auth.get(late.options, ORIGIN) })
    expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
  })

  it('un reto de entrada no sirve para registrar ni uno de otra cuenta', async () => {
    const { env, phone, auth } = await withPasskey()
    const login = await loginOptions(new Device(env))
    const r = await phone.request('POST', '/api/passkeys/register', { challengeId: login.challengeId, response: await new SoftAuthenticator().create({ ...login.options, rp: { id: 'incipit.test' }, user: { id: 'eA' } }, ORIGIN) })
    expect(r).toMatchObject({ status: 400, body: { error: 'passkey' } })
    // Reto de registro de otra cuenta.
    const other = new Device(env)
    await other.createAccount()
    const opts = await other.request<Options>('POST', '/api/passkeys/register/options')
    const r2 = await phone.request('POST', '/api/passkeys/register', { challengeId: opts.body.challengeId, response: await new SoftAuthenticator().create(opts.body.options, ORIGIN) })
    expect(r2).toMatchObject({ status: 400, body: { error: 'passkey' } })
    expect(auth.id).toBeTruthy()
  })

  it('quitar una passkey: deja de servir para entrar; la de otra cuenta no se puede quitar', async () => {
    const { env, db, phone, auth } = await withPasskey()
    const other = new Device(env)
    await other.createAccount()
    expect(await other.request('DELETE', `/api/passkeys/${encodeURIComponent(auth.id)}`)).toMatchObject({ status: 404, body: { error: 'notFound' } })
    expect(db.rows('SELECT * FROM passkeys')).toHaveLength(1)
    expect(await phone.request('DELETE', `/api/passkeys/${encodeURIComponent(auth.id)}`)).toMatchObject({ status: 200, body: { ok: true } })
    expect(db.rows('SELECT * FROM passkeys')).toHaveLength(0)
    const d = new Device(env)
    const opts = await loginOptions(d)
    const r = await d.request('POST', '/api/login/passkey', { challengeId: opts.challengeId, response: await auth.get(opts.options, ORIGIN) })
    expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
  })

  it('respuestas mal formadas: error de passkey, nunca 500', async () => {
    const { env, phone } = await withPasskey()
    const opts = await phone.request<Options>('POST', '/api/passkeys/register/options')
    const bad = await phone.request('POST', '/api/passkeys/register', { challengeId: opts.body.challengeId, response: { id: 'x', response: { clientDataJSON: '!!!' } } })
    expect(bad).toMatchObject({ status: 400, body: { error: 'passkey' } })
    const d = new Device(env)
    for (const response of [null, 'texto', { id: 5 }, { id: 'x', response: {} }, { id: 'x', response: { clientDataJSON: 5 } }]) {
      const lo = await loginOptions(d)
      const r = await d.request('POST', '/api/login/passkey', { challengeId: lo.challengeId, response })
      expect(r).toMatchObject({ status: 401, body: { error: 'passkey' } })
    }
    expect(await d.request('POST', '/api/login/passkey', { response: {} })).toMatchObject({ status: 401, body: { error: 'passkey' } })
  })
})
