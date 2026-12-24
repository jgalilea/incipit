/**
 * Ayudas de las pruebas del Worker: un entorno con D1 simulado y «dispositivos»
 * que guardan sus cookies como un navegador.
 */
import type { SyncRecord } from '../../src/sync/merge'
import type { SyncResponse, WireRecord } from '../../src/sync/protocol'
import type { Env } from '../env'
import { handle } from '../index'
import { FakeD1 } from './d1'

export const ORIGIN = 'https://incipit.test'
export const LOCAL_ORIGIN = 'http://localhost:4818'

/** Límite de peticiones en memoria, con la misma interfaz que el binding. */
export class FakeRateLimit {
  readonly counts = new Map<string, number>()
  constructor(readonly max: number) {}
  async limit({ key }: { key: string }): Promise<{ success: boolean }> {
    const n = (this.counts.get(key) ?? 0) + 1
    this.counts.set(key, n)
    return { success: n <= this.max }
  }
}

export function makeEnv(overrides: Partial<Env> = {}): { env: Env; db: FakeD1 } {
  const db = new FakeD1()
  return { env: { DB: db.asD1(), TURNSTILE_SECRET: 'secreto-de-prueba', ...overrides }, db }
}

export interface ApiResult<T = unknown> {
  status: number
  body: T
  res: Response
  setCookies: string[]
}

interface RequestOptions {
  headers?: Record<string, string>
  /** Cuerpo ya escrito (para probar cuerpos raros). */
  raw?: BodyInit
}

/** Un navegador: guarda las cookies que le pone el Worker y las manda después. */
export class Device {
  readonly cookies = new Map<string, string>()

  constructor(
    readonly env: Env,
    readonly name = 'Pixel · Chrome',
    readonly origin = ORIGIN,
    readonly ip = '203.0.113.7',
  ) {}

  async request<T = unknown>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<ApiResult<T>> {
    const headers = new Headers({ 'CF-Connecting-IP': this.ip })
    if (method !== 'GET') {
      headers.set('Content-Type', 'application/json')
      headers.set('Origin', this.origin)
    }
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '))
    for (const [k, v] of Object.entries(options.headers ?? {})) {
      if (v === '') headers.delete(k)
      else headers.set(k, v)
    }
    const init: RequestInit & { duplex?: 'half' } = { method, headers }
    if (options.raw instanceof ReadableStream) init.duplex = 'half'
    if (options.raw !== undefined) init.body = options.raw
    else if (body !== undefined) init.body = JSON.stringify(body)
    const res = await handle(new Request(this.origin + path, init), this.env)
    const setCookies = res.headers.getSetCookie()
    for (const c of setCookies) {
      const [pair] = c.split(';')
      const eq = pair!.indexOf('=')
      const name = pair!.slice(0, eq)
      const value = pair!.slice(eq + 1)
      if (/Max-Age=0\b/.test(c)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
    const text = await res.clone().text()
    return { status: res.status, body: (text ? JSON.parse(text) : null) as T, res, setCookies }
  }

  /** Crea una cuenta (Turnstile simulado por quien llama) y devuelve la clave. */
  async createAccount(): Promise<string> {
    const r = await this.request<{ key: string }>('POST', '/api/account', { turnstile: 'token-de-prueba', device: this.name })
    if (r.status !== 200) throw new Error(`crear cuenta: ${r.status} ${JSON.stringify(r.body)}`)
    return r.body.key
  }

  async loginWithKey(key: string): Promise<ApiResult> {
    return this.request('POST', '/api/login/key', { key, device: this.name })
  }

  async sync(cursor: number, changes: WireRecord[] = []): Promise<ApiResult<SyncResponse>> {
    return this.request<SyncResponse>('POST', '/api/sync', { cursor, changes })
  }
}

/** Un libro sincronizable con relojes: cada campo cambió en `at` salvo que `clocks` diga otra cosa. */
export function book(id: string, fields: Record<string, unknown>, at: number, clocks: Record<string, number> = {}): WireRecord {
  const data: SyncRecord = { id, ...fields, updatedAt: at, clocks: {} }
  const c: Record<string, number> = {}
  for (const k of Object.keys(fields)) c[k] = clocks[k] ?? at
  data.clocks = c
  data.updatedAt = Math.max(at, ...Object.values(c))
  return { kind: 'book', id, data }
}
