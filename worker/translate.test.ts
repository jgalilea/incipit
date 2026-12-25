import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Device, FakeRateLimit, LOCAL_ORIGIN, makeEnv } from './test/helpers'
import { aiErrorCode, MAX_WORK_BYTES, SIMULATED, TRANSLATE_MODEL } from './translate'
import type { Env } from './env'

/** La forma de una respuesta real de gemma (25-12-2026). */
const answer = (content: string, finish = 'stop') => ({
  id: 'x',
  object: 'chat.completion',
  model: '@cf/google/gemma-4-26b-a4b-it-external',
  choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: finish, logprobs: null }],
  usage: { prompt_tokens: 401, completion_tokens: 390, total_tokens: 791, neurons: 14.28 },
})
const work = (description: unknown) => Response.json({ key: '/works/OL1W', title: 'X', description })

let upstream: { url: string; init: RequestInit }[]
let respond: (url: string) => Response
const run = vi.fn(async (_model: string, _inputs: unknown): Promise<unknown> => answer('Un hobbit y un anillo.'))

beforeEach(() => {
  upstream = []
  respond = () => work('A hobbit and a ring. ([source][1])\n\n----------\n[1]: http://x')
  run.mockClear()
  run.mockImplementation(async () => answer('Un hobbit y un anillo.'))
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (upstream.push({ url, init }), respond(url)))
})
afterEach(() => vi.unstubAllGlobals())

const setup = (o: Partial<Env> = {}) => {
  const { env, db } = makeEnv({ AI: { run }, ...o })
  return { env, db, device: new Device(env) }
}
const post = (d: Device, body: unknown) => d.request<{ translation?: string; partial?: boolean; error?: string }>('POST', '/api/translate', body)

describe('POST /api/translate', () => {
  it('pide la sinopsis a Open Library, la limpia y la traduce; sin usar D1', async () => {
    const { device, db } = setup()
    const res = await post(device, { workId: 'OL1W' })
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ translation: 'Un hobbit y un anillo.', partial: false })
    expect(upstream.map((u) => u.url)).toEqual(['https://openlibrary.org/works/OL1W.json'])
    const [model, inputs] = run.mock.calls[0]! as [string, { messages: { role: string; content: string }[] } & Record<string, unknown>]
    expect(model).toBe(TRANSLATE_MODEL)
    expect(inputs.messages[1]).toEqual({ role: 'user', content: 'A hobbit and a ring.' })
    expect(inputs).toMatchObject({ max_completion_tokens: 1500, temperature: 0.1, chat_template_kwargs: { enable_thinking: false } })
    expect(db.queries).toBe(0)
  })

  it('una sinopsis que ya está en español no gasta IA', async () => {
    const { device } = setup()
    respond = () => work('Un clásico de la literatura universal.')
    expect((await post(device, { workId: 'OL1W' })).status).toBe(400)
    expect(run).not.toHaveBeenCalled()
  })

  it('nunca acepta texto del cliente: solo un id de obra bien formado', async () => {
    const { device } = setup()
    for (const body of [{}, { text: 'Hola' }, { workId: 'OL1M' }, { workId: '../x' }, { workId: 'OL1W?x=1' }, { workId: 7 }])
      expect((await post(device, body)).status, JSON.stringify(body)).toBe(400)
    expect(upstream).toHaveLength(0)
    expect(run).not.toHaveBeenCalled()
  })

  it('las mismas comprobaciones de escritura que las demás rutas', async () => {
    const { device } = setup()
    const res = await device.request('POST', '/api/translate', { workId: 'OL1W' }, { headers: { Origin: 'https://otro.example' } })
    expect(res.status).toBe(403)
  })

  it('10 por minuto y por IP, y un tope entre todos', async () => {
    const { device } = setup({ TRANSLATE_LIMIT: new FakeRateLimit(2) })
    await post(device, { workId: 'OL1W' })
    await post(device, { workId: 'OL1W' })
    expect(await post(device, { workId: 'OL1W' })).toMatchObject({ status: 429, body: { error: 'tooMany' } })
    const global = setup({ TRANSLATE_GLOBAL_LIMIT: new FakeRateLimit(0) })
    expect((await post(global.device, { workId: 'OL1W' })).body.error).toBe('tooMany')
  })

  it('sin cupo diario de la IA, su código propio; sin capacidad, «busy»; lo demás, «server»', async () => {
    const { device } = setup()
    run.mockRejectedValue(new Error('3036: You have used up your daily free allocation of 10,000 neurons. Please upgrade'))
    expect(await post(device, { workId: 'OL1W' })).toMatchObject({ status: 429, body: { error: 'aiLimit' } })
    expect(aiErrorCode(new Error('3040: Capacity temporarily exceeded, please try again.'))).toBe('busy')
    expect(aiErrorCode(new Error('5007: No such model'))).toBe('server')
  })

  it('una respuesta cortada, vacía o rara no es una traducción', async () => {
    const { device } = setup()
    for (const bad of [answer('A medias', 'length'), answer('  '), { choices: [] }, null]) {
      run.mockResolvedValueOnce(bad)
      expect((await post(device, { workId: 'OL1W' })).body.error, JSON.stringify(bad)).toBe('server')
    }
  })

  it('obras fundidas: sigue la redirección (en el JSON o en la cabecera), solo dentro de Open Library', async () => {
    const { device } = setup()
    respond = (url) =>
      url.includes('OL1W')
        ? Response.json({ type: { key: '/type/redirect' }, location: '/works/OL2W' })
        : url.includes('OL2W')
          ? new Response(null, { status: 301, headers: { Location: 'https://openlibrary.org/works/OL3W.json' } })
          : work({ type: '/type/text', value: 'Merged.' })
    expect((await post(device, { workId: 'OL1W' })).status).toBe(200)
    expect(upstream.map((u) => u.url.slice(30))).toEqual(['OL1W.json', 'OL2W.json', 'OL3W.json'])
    upstream = []
    respond = () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/works/OL2W' } })
    expect((await post(device, { workId: 'OL1W' })).status).toBe(404)
    expect(upstream).toHaveLength(1)
  })

  it('obra que no está o sin sinopsis, 404; Open Library caída, «busy»; una ficha enorme, no se lee', async () => {
    const { device } = setup()
    respond = () => new Response('no', { status: 404 })
    expect((await post(device, { workId: 'OL1W' })).status).toBe(404)
    respond = () => work(undefined)
    expect((await post(device, { workId: 'OL1W' })).status).toBe(404)
    respond = () => new Response('', { status: 503 })
    expect((await post(device, { workId: 'OL1W' })).body.error).toBe('busy')
    respond = () => new Response('<html>', { status: 200 })
    expect((await post(device, { workId: 'OL1W' })).body.error).toBe('busy')
    respond = () => work('x'.repeat(MAX_WORK_BYTES))
    expect((await post(device, { workId: 'OL1W' })).body.error).toBe('server')
    expect(run).not.toHaveBeenCalled()
  })

  it('con caché, la misma sinopsis no vuelve a pasar por la IA; si cambia, sí', async () => {
    const stored = new Map<string, string>()
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => (stored.has(r.url) ? new Response(stored.get(r.url)) : undefined),
        put: async (r: Request, res: Response) => void stored.set(r.url, await res.text()),
      },
    })
    const { device } = setup()
    await post(device, { workId: 'OL1W' })
    expect((await post(device, { workId: 'OL1W' })).body.translation).toBe('Un hobbit y un anillo.')
    expect(run).toHaveBeenCalledTimes(1)
    respond = () => work('Another text.')
    await post(device, { workId: 'OL1W' })
    expect(run).toHaveBeenCalledTimes(2)
  })

  it('en local responde simulado, sin salir a ningún sitio', async () => {
    const { env } = setup()
    const res = await post(new Device(env, 'x', LOCAL_ORIGIN), { workId: 'OL1W' })
    expect(res.body).toEqual({ translation: SIMULATED, partial: false })
    expect(upstream).toHaveLength(0)
    expect(run).not.toHaveBeenCalled()
  })
})
