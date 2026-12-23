/**
 * Límites de la plataforma (plan gratuito): los errores de D1 llegan a la app
 * con su propio código para que diga qué pasa y cuándo reintentar.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { d1ErrorCode } from './index'
import { Device, makeEnv } from './test/helpers'

// Mensajes tal cual los documenta Cloudflare (d1/observability/debug-d1).
const WRITE_LIMIT =
  "D1_ERROR: Your account has exceeded D1's free tier daily row write limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue. See https://developers.cloudflare.com/d1/platform/limits/ for more details."
const READ_LIMIT =
  "D1_ERROR: Your account has exceeded D1's free tier daily row read limit. Upgrade to a paid plan or wait until tomorrow (midnight UTC) to continue."

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true, hostname: 'incipit.test' }))
})
afterEach(() => vi.restoreAllMocks())

describe('errores de D1', () => {
  it('cada límite tiene su código', () => {
    expect(d1ErrorCode(new Error(WRITE_LIMIT))).toBe('dailyLimit')
    expect(d1ErrorCode(new Error(READ_LIMIT))).toBe('dailyLimit')
    expect(d1ErrorCode(new Error('D1_ERROR: Exceeded maximum DB size.'))).toBe('serverFull')
    expect(d1ErrorCode(new Error("D1_ERROR: Your account has exceeded D1's maximum account storage limit, please contact Cloudflare"))).toBe('serverFull')
    expect(d1ErrorCode(new Error('D1_ERROR: D1 DB is overloaded. Too many requests queued.'))).toBe('busy')
    expect(d1ErrorCode(new Error('D1_ERROR: Network connection lost.'))).toBe('busy')
    // A veces el detalle va en `cause`.
    expect(d1ErrorCode(new Error('D1_ERROR', { cause: new Error('D1 DB reset because its code was updated.') }))).toBe('busy')
    expect(d1ErrorCode(new Error('otra cosa'))).toBe('server')
  })

  it('la API responde 503 `dailyLimit` cuando D1 se queda sin cuota del día', async () => {
    const { env } = makeEnv()
    const phone = new Device(env)
    await phone.createAccount()
    // A partir de aquí, toda escritura falla como al pasar de 100.000 filas escritas.
    const db = env.DB
    env.DB = new Proxy(db, {
      get(target, prop, recv) {
        if (prop === 'batch') return async () => Promise.reject(new Error(WRITE_LIMIT))
        return Reflect.get(target, prop, recv)
      },
    })
    const r = await phone.sync(0, [{ kind: 'book', id: 'b1', data: { id: 'b1', updatedAt: 1, clocks: { title: 1 }, title: 'Nada' } }])
    expect(r).toMatchObject({ status: 503, body: { error: 'dailyLimit' } })
    expect(r.res.headers.get('Cache-Control')).toBe('no-store')
  })

  it('base llena: 507 `serverFull`', async () => {
    const { env } = makeEnv()
    const phone = new Device(env)
    await phone.createAccount()
    const db = env.DB
    env.DB = new Proxy(db, {
      get(target, prop, recv) {
        if (prop === 'batch') return async () => Promise.reject(new Error('D1_ERROR: Exceeded maximum DB size.'))
        return Reflect.get(target, prop, recv)
      },
    })
    const r = await phone.sync(0, [{ kind: 'book', id: 'b1', data: { id: 'b1', updatedAt: 1, clocks: { title: 1 }, title: 'Nada' } }])
    expect(r).toMatchObject({ status: 507, body: { error: 'serverFull' } })
  })
})
