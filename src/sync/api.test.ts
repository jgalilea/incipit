import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, deviceName, REQUEST_TIMEOUT, SyncApiError } from './api'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('cliente de la API', () => {
  it('una petición que no vuelve cuenta como fallo de red al pasar el plazo (no se queda colgada)', async () => {
    vi.useFakeTimers()
    // Como fetch: no responde nunca, pero se corta si se aborta.
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_, reject) => init.signal?.addEventListener('abort', () => reject(new DOMException('cortada', 'AbortError')))),
    )
    const p = api.sync({ cursor: 0, changes: [] })
    const caught = p.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT + 10)
    const e = await caught
    expect(e).toBeInstanceOf(SyncApiError)
    expect((e as SyncApiError).code).toBe('network')
  })

  it('los errores de la API llegan con su código', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'invalidKey' }), { status: 401 }))
    await expect(api.loginWithKey('x', 'y')).rejects.toMatchObject({ code: 'invalidKey', status: 401 })
  })

  it('un 429 sin JSON es el límite diario de Cloudflare (error 1027), no el nuestro', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Error 1027</html>', { status: 429 }))
    await expect(api.sync({ cursor: 0, changes: [] })).rejects.toMatchObject({ code: 'dailyLimit', status: 429 })
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: 'tooMany' }), { status: 429 }))
    await expect(api.sync({ cursor: 0, changes: [] })).rejects.toMatchObject({ code: 'tooMany' })
  })

  it('una página de error sin JSON cuenta como fallo del servidor', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>error 1102</html>', { status: 503 }))
    await expect(api.account()).rejects.toMatchObject({ code: 'server', status: 503 })
  })

  it('nombre del dispositivo', () => {
    const android = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36'
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'
    const firefox = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'
    expect(deviceName(android)).toBe('Android · Chrome')
    expect(deviceName(iphone)).toBe('iPhone · Safari')
    expect(deviceName(firefox)).toBe('Linux · Firefox')
  })
})
