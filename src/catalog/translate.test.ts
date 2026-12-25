import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { byParagraph, translateSynopsis } from './translate'

let server: ReturnType<typeof vi.fn<(url: string, init: RequestInit) => Promise<Response>>>
beforeEach(() => {
  server = vi.fn(async () => Response.json({ translation: 'Del servidor.', partial: false }))
  vi.stubGlobal('fetch', server)
})
afterEach(() => vi.unstubAllGlobals())

function browser(availability: string, translate = async (p: string) => `es:${p}`) {
  const destroy = vi.fn()
  const create = vi.fn(async (o: { monitor?: (m: EventTarget) => void }) => {
    const m = new EventTarget()
    o.monitor?.(m)
    m.dispatchEvent(Object.assign(new Event('downloadprogress'), { loaded: 0.5 }))
    return { translate, destroy }
  })
  vi.stubGlobal('Translator', { availability: vi.fn(async () => availability), create })
  return { create, destroy }
}

describe('traducir en el navegador', () => {
  it('párrafo a párrafo, sin perder los saltos ni tocar las definiciones de enlaces', async () => {
    const text = 'One.\n\nTwo.\nThree.\n\n[1]: http://x'
    expect(await byParagraph(text, async (p) => p.toUpperCase())).toBe('ONE.\n\nTWO.\nTHREE.\n\n[1]: http://x')
  })

  it('si lo hay, ni pregunta al servidor; avisa de la descarga y lo destruye', async () => {
    const { destroy, create } = browser('downloadable')
    const progress: number[] = []
    expect(await translateSynopsis('OL1W', 'One.\n\nTwo.', 'en', { onDownload: (p) => progress.push(p) })).toEqual({ text: 'es:One.\n\nes:Two.' })
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ sourceLanguage: 'en', targetLanguage: 'es' }))
    expect(progress).toEqual([0.5])
    expect(destroy).toHaveBeenCalled()
    expect(server).not.toHaveBeenCalled()
  })

  it('no disponible, sin idioma o si falla: al servidor, que solo recibe el id de la obra', async () => {
    browser('unavailable')
    expect(await translateSynopsis('OL1W', 'One.', 'en')).toEqual({ text: 'Del servidor.' })
    expect(JSON.parse(String(server.mock.calls[0]![1].body))).toEqual({ workId: 'OL1W' })
    const { create } = browser('available')
    await translateSynopsis('OL1W', 'One.', undefined)
    expect(create).not.toHaveBeenCalled()
    const failing = browser('available', async () => {
      throw new Error('QuotaExceededError')
    })
    expect((await translateSynopsis('OL1W', 'One.', 'en')).text).toBe('Del servidor.')
    expect(failing.destroy).toHaveBeenCalled()
    browser('available', async () => '')
    expect((await translateSynopsis('OL1W', 'One.', 'en')).text).toBe('Del servidor.')
  })

  it('cada fallo del servidor, con su motivo', async () => {
    const reason = async () => translateSynopsis('OL1W', 'x', 'en').catch((e: { reason: string }) => e.reason)
    server.mockResolvedValueOnce(Response.json({ error: 'aiLimit' }, { status: 429 }))
    expect(await reason()).toBe('aiLimit')
    server.mockResolvedValueOnce(Response.json({ error: 'tooMany' }, { status: 429 }))
    expect(await reason()).toBe('tooMany')
    server.mockResolvedValueOnce(new Response('<html>', { status: 503 }))
    expect(await reason()).toBe('failed')
    server.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect(await reason()).toBe('offline')
    server.mockResolvedValueOnce(Response.json({ translation: '' }))
    expect(await reason()).toBe('failed')
  })
})
