/**
 * Turnstile al activar la sincronización: el script de Cloudflare solo se carga
 * entonces, una vez, y su recuadro da el token (o un error que se puede reintentar).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

type Opts = Record<string, (arg?: string) => void> & { sitekey: string }

/** Un navegador con su <head>, y el script de Cloudflare que se comporta como se le diga. */
function fakeBrowser(hostname: string, script: 'ok' | 'error' | 'empty') {
  const appended: { src: string; onload?: () => void; onerror?: () => void; remove: () => void }[] = []
  const rendered: Opts[] = []
  const removed: string[] = []
  const api = {
    render: (_el: unknown, opts: Opts) => (rendered.push(opts), `w${rendered.length}`),
    remove: (id: string) => void removed.push(id),
  }
  const win: { turnstile?: typeof api } = {}
  const state = { script }
  vi.stubGlobal('location', { hostname })
  vi.stubGlobal('window', win)
  vi.stubGlobal('document', {
    createElement: () => ({ remove: vi.fn() }),
    head: {
      appendChild: (s: (typeof appended)[number]) => {
        appended.push(s)
        queueMicrotask(() => {
          if (state.script === 'error') return s.onerror?.()
          if (state.script === 'ok') win.turnstile = api
          s.onload?.()
        })
      },
    },
  })
  return { appended, rendered, removed, state }
}

const load = async () => {
  vi.resetModules()
  return import('./turnstile')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Turnstile', () => {
  it('en localhost no carga nada y manda el token de relleno', async () => {
    const b = fakeBrowser('localhost', 'ok')
    const { turnstileToken } = await load()
    expect(await turnstileToken({} as HTMLElement)).toBe('dev')
    expect(b.appended).toHaveLength(0)
  })

  it('en la web: carga el script una sola vez, en español y sin molestar si no hace falta, y devuelve el token', async () => {
    const b = fakeBrowser('incipit.jgalilea.workers.dev', 'ok')
    const { turnstileToken } = await load()
    const p = turnstileToken({} as HTMLElement)
    await vi.waitFor(() => expect(b.rendered).toHaveLength(1))
    expect(b.appended[0]!.src).toBe('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit')
    expect(b.rendered[0]).toMatchObject({ sitekey: '0x4AAAAAAG-NvdAdnfJBuOOA', language: 'es', appearance: 'interaction-only' })
    b.rendered[0]!.callback!('token-1')
    expect(await p).toBe('token-1')
    await vi.waitFor(() => expect(b.removed).toEqual(['w1']))
    // Otra vez: no vuelve a cargar el script.
    const p2 = turnstileToken({} as HTMLElement)
    await vi.waitFor(() => expect(b.rendered).toHaveLength(2))
    b.rendered[1]!.callback!('token-2')
    expect(await p2).toBe('token-2')
    expect(b.appended).toHaveLength(1)
  })

  it('si el recuadro falla o caduca, error (y se puede volver a intentar)', async () => {
    const b = fakeBrowser('incipit.jgalilea.workers.dev', 'ok')
    const { turnstileToken } = await load()
    const p = turnstileToken({} as HTMLElement)
    await vi.waitFor(() => expect(b.rendered).toHaveLength(1))
    b.rendered[0]!['error-callback']!()
    await expect(p).rejects.toThrow(/Turnstile ha fallado/)
    const p2 = turnstileToken({} as HTMLElement)
    await vi.waitFor(() => expect(b.rendered).toHaveLength(2))
    b.rendered[1]!['expired-callback']!()
    await expect(p2).rejects.toThrow(/caducado/)
  })

  it('si el script no carga (sin red o bloqueado), error; el siguiente intento lo vuelve a cargar', async () => {
    for (const failure of ['error', 'empty'] as const) {
      const b = fakeBrowser('incipit.jgalilea.workers.dev', failure)
      const { turnstileToken } = await load()
      await expect(turnstileToken({} as HTMLElement), failure).rejects.toThrow(/no se ha cargado/)
      b.state.script = 'ok'
      const p = turnstileToken({} as HTMLElement)
      await vi.waitFor(() => expect(b.rendered, failure).toHaveLength(1))
      b.rendered[0]!.callback!('token')
      expect(await p).toBe('token')
      expect(b.appended, failure).toHaveLength(2)
    }
  })
})
