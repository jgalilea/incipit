import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { CatalogError, catalogUrl, exploreWorks, getAuthor, getEditions, getWork, olJson, resetSlots, searchWorks, trimHttpCache } from './openLibrary'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('acceso a los catálogos', () => {
  it('solo pide a los sitios permitidos y por https', () => {
    expect(catalogUrl('/works/OL1W.json').href).toBe('https://openlibrary.org/works/OL1W.json')
    expect(catalogUrl('https://query.wikidata.org/sparql?x=1').hostname).toBe('query.wikidata.org')
    for (const bad of [
      'https://openlibrary.org.evil.example/x',
      'http://openlibrary.org/x',
      '//evil.example/x',
      'javascript:alert(1)',
      'https://evil.example',
    ]) {
      expect(() => catalogUrl(bad), bad).toThrow(CatalogError)
    }
  })

  it('los ids con forma rara cuentan como «no está» y no se piden', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    expect(await getWork('OL1W/../../x')).toBeNull()
    expect(await getAuthor('.evil.example/x')).toBeNull()
    expect(await getEditions('nada')).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('peticiones iguales a la vez se comparten', async () => {
    const fetch = vi.fn(async () => json({ key: '/works/OL1W', title: 'Dune' }))
    vi.stubGlobal('fetch', fetch)
    const [a, b, c] = await Promise.all([getWork('OL1W'), getWork('OL1W'), getWork('OL1W')])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect([a?.title, b?.title, c?.title]).toEqual(['Dune', 'Dune', 'Dune'])
  })

  it('un 429 con Retry-After espera lo que dice el servidor', async () => {
    vi.useFakeTimers()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(json({}, 429, { 'Retry-After': '7' }))
      .mockResolvedValueOnce(json({ ok: 1 }))
    vi.stubGlobal('fetch', fetch)
    const p = olJson<{ ok: number }>('/x.json', { signal: new AbortController().signal })
    await vi.advanceTimersByTimeAsync(6_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(await p).toEqual({ ok: 1 })
  })

  it('una respuesta que no es JSON (una página de error) no se usa ni se guarda', async () => {
    const fetch = vi.fn(async () => new Response('<html>portal cautivo</html>', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    await expect(olJson('/x.json', { persist: true, retries: 0 })).rejects.toThrow(/no se entiende/)
    expect(await db.http.count()).toBe(0)
  })

  it('no más de 4 peticiones a la vez a Open Library', async () => {
    let now = 0
    let peak = 0
    const fetch = vi.fn(async () => {
      peak = Math.max(peak, ++now)
      await new Promise((r) => setTimeout(r, 5))
      now--
      return json({})
    })
    vi.stubGlobal('fetch', fetch)
    await Promise.all(Array.from({ length: 12 }, (_, i) => olJson(`/w${i}.json`)))
    expect(fetch).toHaveBeenCalledTimes(12)
    expect(peak).toBe(4)
  })

  it('la caché de respuestas se recorta: fuera lo de hace más de 30 días', async () => {
    await db.http.bulkPut([
      { url: 'https://openlibrary.org/viejo', body: 1, fetchedAt: Date.now() - 40 * 86_400_000 },
      { url: 'https://openlibrary.org/nuevo', body: 2, fetchedAt: Date.now() },
    ])
    expect(await trimHttpCache()).toBe(1)
    expect((await db.http.toArray()).map((h) => h.url)).toEqual(['https://openlibrary.org/nuevo'])
  })
})

describe('huecos por sitio: lo de fondo deja sitio a lo que pide el usuario', () => {
  const WD = (n: number) => `https://query.wikidata.org/sparql?format=json&query=${n}`

  /** Un Wikidata simulado que responde cuando se le diga (cada petición, la suya). */
  function slowWikidata() {
    const pending: { url: string; done: (r: Response) => void }[] = []
    vi.stubGlobal('fetch', (url: string) => new Promise<Response>((done) => pending.push({ url, done })))
    const answer = async (i = 0) => {
      await vi.waitFor(() => expect(pending.length).toBeGreaterThan(i))
      const [p] = pending.splice(i, 1)
      p!.done(Response.json({ ok: p!.url }))
    }
    return { pending, answer }
  }

  it('con la cola usando Wikidata, una búsqueda entra sin esperar a que acabe', async () => {
    resetSlots()
    // Reloj simulado: lo de fondo con Wikidata espera 3 s entre consultas (vi.waitFor adelanta el reloj).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const wd = slowWikidata()
    // La cola de fondo pide 6 cosas a la vez: solo 1 va a la vez (Wikidata admite 2 y uno queda libre).
    const background = Array.from({ length: 6 }, (_, i) => olJson(WD(i), { background: true }))
    await vi.waitFor(() => expect(wd.pending).toHaveLength(1))
    // Buscar entra ya, por el hueco libre.
    const search = olJson<{ ok: string }>(WD(100))
    await vi.waitFor(() => expect(wd.pending).toHaveLength(2))
    expect(wd.pending[1]!.url).toBe(WD(100))
    await wd.answer(1)
    expect((await search)!.ok).toBe(WD(100))
    // Y si llega otra de Buscar con los dos huecos ocupados, pasa antes que las de fondo que esperan.
    const s2 = olJson<{ ok: string }>(WD(101))
    const s3 = olJson<{ ok: string }>(WD(102))
    await vi.waitFor(() => expect(wd.pending.map((p) => p.url)).toEqual([WD(0), WD(101)]))
    await wd.answer(0) // acaba una de fondo: el hueco es para la otra de Buscar
    await vi.waitFor(() => expect(wd.pending.map((p) => p.url)).toEqual([WD(101), WD(102)]))
    await wd.answer(0)
    await wd.answer(0)
    await Promise.all([s2, s3])
    // Lo de fondo sigue después, de uno en uno y con 3 s entre consultas.
    for (let i = 0; i < 5; i++) {
      await vi.advanceTimersByTimeAsync(3_000)
      await wd.answer(0)
    }
    await Promise.all(background)
  })

  it('tras un 429, lo de fondo para con ese sitio lo que pida (Retry-After); lo del usuario no', async () => {
    resetSlots()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    let calls = 0
    vi.stubGlobal('fetch', async (url: string) => {
      calls++
      if (url === WD(1)) return new Response('', { status: 429, headers: { 'Retry-After': '20' } })
      return Response.json({ ok: url })
    })
    const first = olJson(WD(1), { retries: 0 }).catch((e: unknown) => e)
    expect(await first).toBeInstanceOf(CatalogError)
    // Lo de fondo espera los 20 s.
    const bg = olJson(WD(2), { background: true })
    await vi.advanceTimersByTimeAsync(19_000)
    expect(calls).toBe(1)
    // Lo del usuario, no.
    expect(await olJson(WD(3))).toEqual({ ok: WD(3) })
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(1_500)
    expect(await bg).toEqual({ ok: WD(2) })
    expect(calls).toBe(3)
  })
})

describe('un rechazo que el navegador no deja ver (403 o 429 sin CORS: «Failed to fetch» con conexión)', () => {
  const WD = 'https://query.wikidata.org/sparql?format=json&query=x'

  it('lo del usuario lo intenta dos veces como mucho; lo de fondo para un minuto con ese sitio', async () => {
    resetSlots()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    let calls = 0
    vi.stubGlobal('fetch', async () => {
      calls++
      throw new TypeError('Failed to fetch')
    })
    const user = olJson(WD).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(10_000)
    expect(await user).toBeInstanceOf(CatalogError)
    expect(calls).toBe(2)
    // Lo de fondo, mientras tanto, no pregunta (el sitio está rechazando).
    const bg = olJson(WD, { background: true, retries: 0 }).catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(50_000)
    expect(calls).toBe(2)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(await bg).toBeInstanceOf(CatalogError)
    expect(calls).toBe(3)
  })
})

describe('lo de fondo con Wikidata: como mucho una consulta cada 3 s', () => {
  it('espaciadas aunque Wikidata responda al momento; lo del usuario no espera', async () => {
    resetSlots()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const at: number[] = []
    vi.stubGlobal('fetch', async (url: string) => (at.push(Date.now()), Response.json({ ok: url })))
    const t0 = Date.now()
    const bg = [1, 2, 3].map((n) => olJson(`https://query.wikidata.org/sparql?format=json&query=${n}`, { background: true }))
    await vi.advanceTimersByTimeAsync(100)
    expect(at).toHaveLength(1)
    // Lo del usuario entra ya.
    expect(await olJson('https://query.wikidata.org/sparql?format=json&query=u')).toEqual({ ok: expect.any(String) })
    expect(at).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(6_500)
    await Promise.all(bg)
    const background = [at[0]!, ...at.slice(2)].map((t) => t - t0)
    expect(background[1]! - background[0]!).toBeGreaterThanOrEqual(3000)
    expect(background[2]! - background[1]!).toBeGreaterThanOrEqual(3000)
    // Open Library no tiene esa pausa.
    const ol = [1, 2].map((n) => olJson(`/works/OL${n}W.json`, { background: true }))
    await vi.advanceTimersByTimeAsync(50)
    await Promise.all(ol)
    expect(at).toHaveLength(6)
  })
})

describe('peticiones compartidas y canceladas (segunda revisión)', () => {
  const WD = (q: string) => `https://query.wikidata.org/sparql?format=json&query=${q}`

  it('lo del usuario no se suma a una igual de fondo que espera (no hereda su espera)', async () => {
    resetSlots()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const urls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => (urls.push(url), Response.json({ ok: url })))
    const first = olJson(WD('a'), { background: true })
    await vi.advanceTimersByTimeAsync(10)
    // Esta de fondo espera los 3 s de pausa…
    const waitingBg = olJson(WD('b'), { background: true })
    await vi.advanceTimersByTimeAsync(10)
    // …y la misma del usuario sale ya, por su cuenta.
    expect(await olJson(WD('b'))).toEqual({ ok: WD('b') })
    expect(urls).toEqual([WD('a'), WD('b')])
    await vi.advanceTimersByTimeAsync(3_500)
    await Promise.all([first, waitingBg])
    expect(urls).toEqual([WD('a'), WD('b'), WD('b')])
  })

  it('una petición cancelada mientras espera turno no sale; si otra la sigue esperando, sí', async () => {
    resetSlots()
    const urls: string[] = []
    const answers: (() => void)[] = []
    vi.stubGlobal('fetch', (url: string) => {
      urls.push(url)
      return new Promise<Response>((done) => answers.push(() => done(Response.json({ ok: url }))))
    })
    // Los dos turnos de Wikidata, ocupados.
    const busy = [olJson(WD('1')), olJson(WD('2'))]
    await vi.waitFor(() => expect(urls).toHaveLength(2))
    // Una búsqueda que se abandona mientras espera.
    const ctrl = new AbortController()
    const abandoned = olJson(WD('x'), { signal: ctrl.signal }).catch((e: unknown) => e)
    // Otra igual compartida por dos, de las que solo una se cancela.
    const ctrl2 = new AbortController()
    const keptA = olJson(WD('y'), { signal: ctrl2.signal }).catch((e: unknown) => e)
    const keptB = olJson(WD('y'), { signal: new AbortController().signal })
    ctrl.abort()
    ctrl2.abort()
    expect(await abandoned).toMatchObject({ kind: 'aborted' })
    expect(await keptA).toMatchObject({ kind: 'aborted' })
    // Se liberan los turnos: sale la que alguien sigue esperando, no la abandonada.
    answers.shift()!()
    await vi.waitFor(() => expect(urls).toHaveLength(3))
    expect(urls[2]).toBe(WD('y'))
    for (const a of answers.splice(0)) a()
    expect(await keptB).toEqual({ ok: WD('y') })
    await Promise.all(busy)
    expect(urls).not.toContain(WD('x'))
  })
})

describe('explorar por temática', () => {
  const urls: URL[] = []
  beforeEach(() => {
    urls.length = 0
    resetSlots()
    vi.stubGlobal('fetch', async (url: string) => {
      urls.push(new URL(url))
      return Response.json({ numFound: 45, docs: [{ key: '/works/OL1W', title: 'Uno' }, { key: '/works/OL2W' }] })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('pide los temas fijos del género, en español, por más leídos, de 40 en 40 y desde donde se diga', async () => {
    const res = await exploreWorks('scifi', { offset: 40 })
    expect(urls[0]!.pathname).toBe('/search.json')
    expect(urls[0]!.searchParams.get('q')).toBe('subject:"science fiction" language:spa')
    expect(Object.fromEntries(urls[0]!.searchParams)).toMatchObject({ sort: 'readinglog', lang: 'es', limit: '40', offset: '40' })
    expect(urls[0]!.searchParams.get('fields')!.split(',')).toContain('subject')
    // Cuántos devolvió el servidor, aunque uno no valga.
    expect(res).toMatchObject({ total: 45, count: 2 })
    expect(res.docs.map((d) => d.key)).toEqual(['/works/OL1W'])
    await exploreWorks('comics')
    expect(urls[1]!.searchParams.get('q')).toBe('subject:("comic books, strips, etc." OR "manga") language:spa')
  })

  it('lo que no es un género no llega a ninguna consulta', async () => {
    expect((await exploreWorks('x" OR y' as never)).docs).toEqual([])
    expect((await exploreWorks('toString' as never)).docs).toEqual([])
    expect(urls).toHaveLength(0)
  })
})

describe('búsquedas recientes (en memoria)', () => {
  beforeEach(() => resetSlots())

  const answer = () => json({ numFound: 1, docs: [{ key: '/works/OL1W', title: 'Dune', author_name: ['Frank Herbert'] }] })
  const calls = () => {
    const fetch = vi.fn(async (_url: string) => answer())
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('la misma búsqueda no se repite durante 10 minutos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const fetch = calls()
    await searchWorks('dune')
    vi.setSystemTime(Date.now() + 9 * 60_000)
    expect((await searchWorks('dune')).docs[0]!.title).toBe('Dune')
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + 61_000)
    await searchWorks('dune')
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('quien recibe los resultados puede cambiarlos sin tocar lo guardado', async () => {
    calls()
    const first = await searchWorks('dune')
    first.docs[0]!.author_name!.push('Otra')
    const second = await searchWorks('dune')
    second.docs[0]!.title = 'Cambiado'
    expect((await searchWorks('dune')).docs[0]).toMatchObject({ title: 'Dune', author_name: ['Frank Herbert'] })
  })

  it('un error no se guarda', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(json({}, 500)).mockImplementation(async () => answer())
    vi.stubGlobal('fetch', fetch)
    await expect(searchWorks('dune', { retries: 0 })).rejects.toThrow(CatalogError)
    expect((await searchWorks('dune')).total).toBe(1)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('solo las 20 últimas', async () => {
    const fetch = calls()
    for (let i = 0; i < 20; i++) await searchWorks(`libro ${i}`)
    await searchWorks('libro 0') // usada: pasa a ser la más reciente
    await searchWorks('libro 20')
    expect(fetch).toHaveBeenCalledTimes(21)
    await searchWorks('libro 0')
    expect(fetch).toHaveBeenCalledTimes(21)
    await searchWorks('libro 1')
    expect(fetch).toHaveBeenCalledTimes(22)
  })

  it('la búsqueda no pide los temas; explorar, sí', async () => {
    const fetch = calls()
    await searchWorks('dune')
    await exploreWorks('fantasy')
    const fields = fetch.mock.calls.map(([url]) => new URL(url).searchParams.get('fields')!.split(','))
    expect(fields[0]).not.toContain('subject')
    expect(fields[1]).toContain('subject')
  })
})
