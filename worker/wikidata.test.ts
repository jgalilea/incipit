/**
 * Plan B de Wikidata (worker/wikidata.ts): solo consultas que arma el propio
 * servidor, con el contacto de la app, y nada más.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSparql, sparqlUrl } from '../src/catalog/sparql'
import { Device, FakeRateLimit, LOCAL_ORIGIN, makeEnv } from './test/helpers'

let upstream: { url: string; headers: Headers }[] = []
let answer: () => Response = () => Response.json({ results: { bindings: [{ x: { value: '1' } }] } })

beforeEach(() => {
  upstream = []
  answer = () => Response.json({ results: { bindings: [{ x: { value: '1' } }] } })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    upstream.push({ url: String(input), headers: new Headers(init?.headers) })
    return answer()
  })
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => vi.restoreAllMocks())

const ask = (d: Device, body: unknown) => d.request('POST', '/api/wikidata', body)

describe('Wikidata a través del servidor', () => {
  it('arma la consulta con las funciones de la app, se presenta con su contacto y devuelve la respuesta tal cual', async () => {
    const { env, db } = makeEnv()
    const d = new Device(env)
    const req = { kind: 'seriesForWorks', works: ['OL1W', 'OL2W'] }
    const before = db.queries
    const r = await ask(d, req)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ results: { bindings: [{ x: { value: '1' } }] } })
    expect(r.res.headers.get('Cache-Control')).toBe('no-store')
    expect(upstream).toHaveLength(1)
    expect(upstream[0]!.url).toBe(sparqlUrl(buildSparql(req)!))
    expect(upstream[0]!.headers.get('User-Agent')).toBe('Incipit/2.0 (https://github.com/jgalilea/incipit)')
    // Sin sesión y sin tocar D1.
    expect(db.queries).toBe(before)
  })

  it('no es un intermediario abierto: una consulta libre, otro tipo o datos que no valen, 400 sin preguntar a Wikidata', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    const bad = [
      { query: 'SELECT * WHERE { ?s ?p ?o }' },
      { kind: 'nada' },
      { kind: 'workByOl', workId: 'OL1W" } ?x ?y ?z {' },
      { kind: 'details', item: 'Q1 } ?x {' },
      { kind: 'seriesForWorks', works: [] },
      { kind: 'seriesForWorks', works: Array.from({ length: 61 }, (_, i) => `OL${i}W`) },
      { kind: 'seriesByTitle', pairs: [{ title: 'x'.repeat(301), author: 'a' }] },
      { kind: 'seriesByTitle', pairs: [{ title: 'Dune' }] },
      { kind: 'authorNames', authors: ['OL1W'] },
      // Las de completar la biblioteca: lo de fondo nunca viene por aquí (decidido con el usuario).
      { kind: 'detailsForWorks', works: ['OL1W'] },
      { kind: 'detailsForItems', items: ['Q1'] },
      { kind: 'genres', items: ['Q1'] },
      'texto',
    ]
    for (const body of bad) expect((await ask(d, body)).status, JSON.stringify(body).slice(0, 60)).toBe(400)
    expect(upstream).toHaveLength(0)
  })

  it('los títulos raros van como literales y no cambian la consulta', async () => {
    const { env } = makeEnv()
    const r = await ask(new Device(env), { kind: 'seriesByTitle', pairs: [{ title: 'El "último" } deseo', author: 'andrzej sapkowski' }] })
    expect(r.status).toBe(200)
    const q = new URL(upstream[0]!.url).searchParams.get('query')!
    expect(q).toContain('("El \\"último\\" } deseo"@es "andrzej sapkowski")')
  })

  it('como el resto de la API: solo POST con JSON y desde la propia web', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    expect((await d.request('GET', '/api/wikidata')).status).toBe(404)
    expect((await d.request('POST', '/api/wikidata', { kind: 'details', item: 'Q1' }, { headers: { Origin: 'https://otra.web' } })).status).toBe(403)
    expect((await d.request('POST', '/api/wikidata', undefined, { raw: '{"kind":"details","item":"Q1"}', headers: { 'Content-Type': 'text/plain' } })).status).toBe(403)
    expect(upstream).toHaveLength(0)
  })

  it('si Wikidata falla: 503 si está ocupada (429, 5xx, sin respuesta) y 500 si rechaza al servidor; sin registrar la consulta', async () => {
    const { env } = makeEnv()
    const d = new Device(env)
    const req = { kind: 'details', item: 'Q7243' }
    answer = () => new Response('<html>…</html>', { status: 429 })
    expect(await ask(d, req)).toMatchObject({ status: 503, body: { error: 'busy' } })
    answer = () => new Response('<html>…</html>', { status: 502 })
    expect(await ask(d, req)).toMatchObject({ status: 503, body: { error: 'busy' } })
    answer = () => new Response('<html>Automated SPARQL traffic…</html>', { status: 403 })
    expect(await ask(d, req)).toMatchObject({ status: 500, body: { error: 'server' } })
    answer = () => {
      throw new TypeError('sin red')
    }
    expect(await ask(d, req)).toMatchObject({ status: 503, body: { error: 'busy' } })
    const logged = vi.mocked(console.error).mock.calls.flat().join(' ')
    expect(logged).not.toContain('Q7243')
  })

  it('60 por minuto y por IP', async () => {
    const limit = new FakeRateLimit(2)
    const { env } = makeEnv({ WIKIDATA_LIMIT: limit as unknown as RateLimit })
    const d = new Device(env)
    const req = { kind: 'details', item: 'Q1' }
    expect((await ask(d, req)).status).toBe(200)
    expect((await ask(d, req)).status).toBe(200)
    expect(await ask(d, req)).toMatchObject({ status: 429, body: { error: 'tooMany' } })
    expect([...limit.counts.keys()]).toEqual(['203.0.113.7'])
  })

  it('en local (desarrollo y pruebas) no sale a internet', async () => {
    const { env } = makeEnv()
    const r = await ask(new Device(env, 'Pixel · Chrome', LOCAL_ORIGIN), { kind: 'details', item: 'Q1' })
    expect(r).toMatchObject({ status: 503, body: { error: 'busy' } })
    expect(upstream).toHaveLength(0)
  })
})

describe('Wikidata a través del servidor: topes y caché (segunda revisión)', () => {
  it('un tope para todos juntos, además del de cada IP', async () => {
    const global = new FakeRateLimit(3)
    const { env } = makeEnv({ WIKIDATA_GLOBAL_LIMIT: global as unknown as RateLimit })
    const req = { kind: 'details', item: 'Q1' }
    // Tres IP distintas: entre todas, el tope global.
    for (const ip of ['198.51.100.1', '198.51.100.2', '198.51.100.3']) expect((await ask(new Device(env, 'x', undefined, ip), req)).status).toBe(200)
    expect(await ask(new Device(env, 'x', undefined, '198.51.100.4'), req)).toMatchObject({ status: 429, body: { error: 'tooMany' } })
    expect([...global.counts.keys()]).toEqual(['todos'])
  })

  it('las consultas que podrían devolver miles de filas llevan LIMIT', () => {
    expect(buildSparql({ kind: 'seriesMembers', item: 'Q1' })).toMatch(/LIMIT 1000$/)
    expect(buildSparql({ kind: 'worksOfAuthors', authors: ['Q1'] })).toMatch(/LIMIT 4000$/)
  })

  it('los datos de varios elementos (los arma la app al completar): ids comprobados y como mucho 25', () => {
    const items = (n: number) => Array.from({ length: n }, (_, i) => `Q${i + 1}`)
    expect(buildSparql({ kind: 'detailsForItems', items: items(25) })).toContain('VALUES ?w { wd:Q1 wd:Q2')
    for (const bad of [[], items(26), ['Q1 } ?x {'], ['OL1W'], 'Q1']) expect(buildSparql({ kind: 'detailsForItems', items: bad })).toBeNull()
    expect(buildSparql({ kind: 'genres', items: items(50) })).toContain('wdt:P136')
    for (const bad of [[], items(51), ['Q1 } ?x {']]) expect(buildSparql({ kind: 'genres', items: bad })).toBeNull()
  })

  it('una consulta repetida sale de la caché de Cloudflare sin llegar a Wikidata', async () => {
    const stored = new Map<string, Response>()
    vi.stubGlobal('caches', {
      default: {
        match: async (r: Request) => stored.get(r.url)?.clone(),
        put: async (r: Request, res: Response) => void stored.set(r.url, res),
      },
    })
    const { env } = makeEnv()
    const d = new Device(env)
    const req = { kind: 'details', item: 'Q7243' }
    const first = await ask(d, req)
    expect(first.res.headers.get('X-Incipit-Cache')).toBe('miss')
    const second = await ask(d, req)
    expect(second.res.headers.get('X-Incipit-Cache')).toBe('hit')
    expect(second.body).toEqual(first.body)
    expect(upstream).toHaveLength(1)
    // Se guarda un día; al navegador, sin caché.
    expect([...stored.values()][0]!.headers.get('Cache-Control')).toBe('public, max-age=86400')
    expect(second.res.headers.get('Cache-Control')).toBe('no-store')
    // Un error no se guarda.
    answer = () => new Response('', { status: 503 })
    expect((await ask(d, { kind: 'details', item: 'Q1' })).status).toBe(503)
    expect(stored.size).toBe(1)
    vi.unstubAllGlobals()
  })
})
