import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { authorCountries, findWikidata, pickSeries, resetWikidataRoute, seriesByTitle, seriesForWorks, seriesMembers, wikidataByAuthors, wikidataForWorks, wikidataRejected, wikipediaSummary } from './wikidata'
import { resetSlots, setLeaving } from './openLibrary'

type Row = Record<string, { value: string } | undefined>
const v = (value: string) => ({ value })
const q = (id: string) => v(`http://www.wikidata.org/entity/${id}`)
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const bindings = (rows: Row[]) => json({ results: { bindings: rows } })

/** Simula Wikidata: cada consulta recibe las filas que devuelva `answer`. Devuelve las consultas enviadas. */
function serve(answer: (query: string) => Row[]) {
  const queries: string[] = []
  const urls: URL[] = []
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input)
    urls.push(url)
    const query = url.searchParams.get('query') ?? ''
    queries.push(query)
    return bindings(answer(query))
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch, queries, urls }
}

beforeEach(async () => {
  await db.delete()
  await db.open()
  resetWikidataRoute()
  resetSlots()
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('elegir saga', () => {
  it('sin sagas, undefined', () => {
    expect(pickSeries([])).toBeUndefined()
  })

  it('con número gana a sin número; en español, a en inglés', () => {
    expect(
      pickSeries([
        { item: 'Q1', name: 'Mistborn', spanish: true },
        { item: 'Q2', name: 'Mistborn', spanish: false, index: '1' },
      ])?.item,
    ).toBe('Q2')
    expect(
      pickSeries([
        { item: 'Q1', name: 'Mistborn', spanish: false, index: '1' },
        { item: 'Q2', name: 'Nacidos de la bruma', spanish: true, index: '1' },
      ])?.item,
    ).toBe('Q2')
  })

  it('no reordena la lista que recibe', () => {
    const list = [
      { item: 'Q1', name: 'Cosmere', spanish: false },
      { item: 'Q2', name: 'Nacidos de la bruma', spanish: true, index: '1' },
    ]
    pickSeries(list)
    expect(list[0]!.item).toBe('Q1')
  })
})

describe('países de los autores', () => {
  it('ignora las filas sin autor y, con varios lugares de nacimiento, elige uno estable (orden alfabético)', () => {
    const rows = [{ born: v('Francia') }, { a: q('Q1'), born: v('Rusia') }, { a: q('Q1'), born: v('Bielorrusia') }]
    expect(authorCountries(rows)).toEqual(['Bielorrusia'])
  })

  it('sin filas, ningún país', () => {
    expect(authorCountries([])).toEqual([])
  })
})

describe('la obra en Wikidata', () => {
  it('con un id de obra con forma rara no pregunta nada', async () => {
    const { fetch } = serve(() => [])
    expect(await findWikidata('OL1W" } . ?x ?y ?z . #', ['Q1'], ['Dune'])).toBeNull()
    expect(await findWikidata('OL1M', [], [])).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('por su id de Open Library: pide los detalles y los junta', async () => {
    const { queries, urls } = serve((query) =>
      query.includes('wdt:P648')
        ? [{ w: q('Q2778373') }]
        : [
            {
              w: q('Q2778373'),
              es: v('El imperio final'),
              s: q('Q268100'),
              ses: v('Nacidos de la bruma'),
              n: v('1'),
              wiki: v('https://es.wikipedia.org/wiki/El_imperio_final_%28novela%29'),
              a: q('Q370827'),
              born: v('Estados Unidos'),
            },
          ],
    )
    const info = await findWikidata('OL1W', [], ['El imperio final'])
    expect(info).toEqual({
      item: 'Q2778373',
      titleEs: 'El imperio final',
      series: { item: 'Q268100', name: 'Nacidos de la bruma', spanish: true, index: '1', labels: ['Nacidos de la bruma'] },
      countries: ['Estados Unidos'],
      wikipediaEs: 'El imperio final (novela)',
    })
    expect(queries[0]).toContain('"OL1W"')
    expect(queries[1]).toContain('wd:Q2778373')
    // Solo se pregunta a Wikidata, y con el Accept que pide.
    expect(urls.every((u) => u.hostname === 'query.wikidata.org')).toBe(true)
    const init = vi.mocked(fetch).mock.calls[0]![1] as RequestInit
    expect((init.headers as Record<string, string>).Accept).toBe('application/sparql-results+json')
    // Y presentándose con un contacto, como pide la política de Wikimedia.
    expect((init.headers as Record<string, string>)['Api-User-Agent']).toBe('Incipit/2.0 (https://github.com/jgalilea/incipit)')
  })

  it('sin enlace directo, la busca entre las obras de sus autores por el título', async () => {
    const { queries } = serve((query) => {
      if (query.includes('wdt:P648')) return []
      if (query.includes('VALUES ?a'))
        return [
          { w: q('Q10'), l: v('The Well of Ascension') },
          { w: q('Q11'), l: v('El Imperio Final') },
        ]
      return [{ w: q('Q11'), es: v('El imperio final') }]
    })
    const info = await findWikidata('OL1W', ['Q370827', 'Q1 } ?x ?y ?z . {', 'nada'], ['El imperio final'])
    expect(info?.item).toBe('Q11')
    // Los ids de autor que no tienen forma de id no llegan a la consulta.
    expect(queries[1]).toContain('wd:Q370827')
    expect(queries[1]).not.toContain('?x ?y ?z')
    expect(queries[1]).not.toContain('nada')
  })

  it('sin enlace ni autores válidos, null sin más consultas', async () => {
    const { fetch } = serve(() => [])
    expect(await findWikidata('OL1W', ['malo'], ['Dune'])).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('si ningún título coincide, null', async () => {
    serve((query) => (query.includes('VALUES ?a') ? [{ w: q('Q10'), l: v('Otro libro') }] : []))
    expect(await findWikidata('OL1W', ['Q1'], ['El imperio final'])).toBeNull()
  })

  it('un resultado que no es un item de Wikidata no se usa', async () => {
    const { fetch } = serve((query) => (query.includes('wdt:P648') ? [{ w: v('http://evil.example/x" } #') }] : []))
    expect(await findWikidata('OL1W', [], [])).toBeNull()
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})

describe('resumen de la Wikipedia', () => {
  it('pide el artículo por su título (con guiones bajos) y devuelve el extracto', async () => {
    const fetch = vi.fn(async () => json({ type: 'standard', extract: 'Novela de fantasía.' }))
    vi.stubGlobal('fetch', fetch)
    expect(await wikipediaSummary('El imperio final (novela)')).toBe('Novela de fantasía.')
    const url = new URL((fetch.mock.calls[0] as unknown as [string])[0])
    expect(url.hostname).toBe('es.wikipedia.org')
    expect(url.pathname).toBe('/api/rest_v1/page/summary/El_imperio_final_(novela)')
  })

  it('una página de desambiguación o sin extracto no vale', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ type: 'disambiguation', extract: 'Puede referirse a…' })),
    )
    expect(await wikipediaSummary('Dune')).toBeNull()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ type: 'standard' })),
    )
    expect(await wikipediaSummary('Otra')).toBeNull()
  })
})

describe('saga de varias obras a la vez', () => {
  it('una sola consulta con los ids válidos; los raros no se envían', async () => {
    const { fetch, queries } = serve(() => [
      { olid: v('OL1W'), s: q('Q1'), sen: v('Cosmere'), n: v('1') },
      { olid: v('OL1W'), s: q('Q2'), ses: v('Nacidos de la bruma'), n: v('1') },
      { olid: v('OL1W'), s: q('Q2'), ses: v('Nacidos de la bruma'), n: v('1') },
      { olid: v('OL2W'), s: q('Q3'), smul: v('Harry Potter'), n: v('2') },
      { olid: v('OL3W'), s: q('Q4') },
    ])
    const map = await seriesForWorks(['OL1W', 'OL2W', 'OL3W', 'OL4W" } ?x ?y ?z {'])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(queries[0]).toContain('"OL1W" "OL2W" "OL3W"')
    expect(queries[0]).not.toContain('?x ?y ?z')
    expect(map.get('OL1W')).toEqual({ item: 'Q2', name: 'Nacidos de la bruma', spanish: true, index: '1' })
    expect(map.get('OL2W')).toEqual({ item: 'Q3', name: 'Harry Potter', spanish: true, index: '2' })
    // Una saga sin nombre en ningún idioma no sirve.
    expect(map.has('OL3W')).toBe(false)
  })

  it('sin ids válidos, no pregunta', async () => {
    const { fetch } = serve(() => [])
    expect((await seriesForWorks(['nada', 'OL1M'])).size).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
  })
})

describe('saga por título y autor', () => {
  it('envía el título (también en tipo oración) y el autor en minúsculas, y asigna la saga a la obra', async () => {
    const { queries } = serve(() => [
      { t: v('Palabras radiantes'), au: v('brandon sanderson'), s: q('Q5'), ses: v('El archivo de las tormentas'), n: v('2') },
    ])
    const map = await seriesByTitle([
      { workId: 'OL1W', titles: ['Palabras Radiantes', ''], author: 'Brandon Sanderson' },
      { workId: 'OL2W', titles: ['Sin autor'] },
    ])
    expect(map.get('OL1W')).toEqual({ item: 'Q5', name: 'El archivo de las tormentas', spanish: true, index: '2' })
    expect(map.has('OL2W')).toBe(false)
    expect(queries).toHaveLength(1)
    expect(queries[0]).toContain('("Palabras Radiantes"@es "brandon sanderson")')
    expect(queries[0]).toContain('("Palabras radiantes"@mul "brandon sanderson")')
    expect(queries[0]).toContain('("Palabras radiantes"@en "brandon sanderson")')
    // La obra sin autor no se envía.
    expect(queries[0]).not.toContain('Sin autor')
  })

  it('las comillas de un título no rompen la consulta', async () => {
    const { queries } = serve(() => [])
    await seriesByTitle([{ workId: 'OL1W', titles: ['El "último" deseo'], author: 'Andrzej Sapkowski' }])
    expect(queries[0]).toContain('"El \\"último\\" deseo"@es')
  })

  it('sin obras con autor, no pregunta', async () => {
    const { fetch } = serve(() => [])
    expect((await seriesByTitle([{ workId: 'OL1W', titles: ['Dune'] }])).size).toBe(0)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('muchas obras: la consulta va en trozos (no pasa de 25 pares cada una)', async () => {
    const { fetch } = serve(() => [])
    // «título 3» y su tipo oración «Título 3»: dos pares por obra.
    const works = Array.from({ length: 20 }, (_, i) => ({ workId: `OL${i}W`, titles: [`título ${i}`], author: 'Autor' }))
    await seriesByTitle(works)
    // 20 obras × 2 pares = 40 pares → 2 consultas.
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('tomos de una saga', () => {
  it('con un id de saga raro no pregunta', async () => {
    const { fetch } = serve(() => [])
    expect(await seriesMembers('Q1 } ?x ?y ?z {')).toEqual([])
    expect(fetch).not.toHaveBeenCalled()
  })

  it('un tomo por item, con su número, su id de Open Library y si el título es el español', async () => {
    const { queries } = serve(() => [
      { w: q('Q10'), olid: v('OL1W'), n: v('1'), les: v('El imperio final'), len: v('The Final Empire') },
      { w: q('Q10'), olid: v('OL1W'), n: v('1'), len: v('The Final Empire') },
      { w: q('Q11'), n: v('2'), len: v('The Well of Ascension') },
      { w: q('Q12'), lmul: v('Secret History') },
      { w: q('Q13') },
    ])
    expect(await seriesMembers('Q268100')).toEqual([
      { workId: 'OL1W', title: 'El imperio final', spanish: true, index: '1' },
      { workId: undefined, title: 'The Well of Ascension', spanish: false, index: '2' },
      { workId: undefined, title: 'Secret History', spanish: false, index: undefined },
    ])
    expect(queries[0]).toContain('wd:Q268100')
  })
})

describe('plan B: si Wikidata rechaza al navegador, a través del servidor de Incipit', () => {
  /** Wikidata rechaza al navegador (como el 403 sin CORS: «Failed to fetch»); el servidor de Incipit responde. */
  function blocked(server: (body: Record<string, unknown>) => Response = () => bindings([{ olid: v('OL1W'), s: q('Q2'), ses: v('Nacidos de la bruma'), n: v('1') }])) {
    const direct: string[] = []
    const viaServer: Record<string, unknown>[] = []
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (input === '/api/wikidata') {
        const body = JSON.parse(String(init!.body)) as Record<string, unknown>
        viaServer.push(body)
        expect(init!.method).toBe('POST')
        return server(body)
      }
      direct.push(input)
      throw new TypeError('Failed to fetch')
    })
    return { direct, viaServer }
  }

  it('lo que pide el usuario: una vez directo y, al fallar, por el servidor (el tipo y los datos, no la consulta)', async () => {
    const { direct, viaServer } = blocked()
    const map = await seriesForWorks(['OL1W', 'OL2W'])
    expect(map.get('OL1W')).toMatchObject({ name: 'Nacidos de la bruma', index: '1' })
    expect(direct).toHaveLength(1)
    expect(viaServer).toEqual([{ kind: 'seriesForWorks', works: ['OL1W', 'OL2W'] }])
  })

  it('se recuerda una hora: mientras, no se insiste con Wikidata desde el navegador', async () => {
    const { direct, viaServer } = blocked()
    // Obras distintas: la misma consulta seguida ya no se repite (se recuerda en memoria).
    await seriesForWorks(['OL1W'])
    await seriesForWorks(['OL2W'])
    await seriesForWorks(['OL3W'])
    expect(direct).toHaveLength(1)
    expect(viaServer).toHaveLength(3)
  })

  it('lo de fondo (completar la biblioteca) nunca va por el servidor', async () => {
    const { viaServer } = blocked()
    await expect(findWikidata('OL1W', [], ['Dune'], { background: true, retries: 0 })).rejects.toBeTruthy()
    expect(viaServer).toHaveLength(0)
  })

  it('un 5xx de Wikidata no se pregunta otra vez por el servidor (la cargaría más) ni se recuerda como rechazo', async () => {
    const direct: string[] = []
    const viaServer: unknown[] = []
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (input === '/api/wikidata') {
        viaServer.push(JSON.parse(String(init!.body)))
        return bindings([])
      }
      direct.push(input)
      return new Response('', { status: 503 })
    })
    await expect(seriesForWorks(['OL1W'])).rejects.toMatchObject({ status: 503 })
    await expect(seriesForWorks(['OL1W'])).rejects.toMatchObject({ status: 503 })
    expect(direct).toHaveLength(2)
    expect(viaServer).toHaveLength(0)
  })

  it('lo de fondo: un rechazo se recuerda, y durante esa hora no vuelve a preguntar desde el navegador', async () => {
    const { direct, viaServer } = blocked()
    await expect(findWikidata('OL1W', [], ['Dune'], { background: true, retries: 0 })).rejects.toBeTruthy()
    expect(direct).toHaveLength(1)
    await expect(findWikidata('OL2W', [], ['Nada'], { background: true, retries: 0 })).rejects.toBeTruthy()
    expect(direct).toHaveLength(1)
    expect(viaServer).toHaveLength(0)
    // Lo del usuario, por el servidor.
    await seriesForWorks(['OL1W'])
    expect(direct).toHaveLength(1)
    expect(viaServer).toHaveLength(1)
  })

  it('lo de fondo, sin CORS: un solo intento, y el rechazo se recuerda al primero (antes, 4 en 3 minutos)', async () => {
    const { direct, viaServer } = blocked()
    // Sin `retries`: como lo llama la cola de verdad.
    await expect(findWikidata('OL1W', [], ['Dune'], { background: true })).rejects.toBeTruthy()
    expect(direct).toHaveLength(1)
    expect(wikidataRejected()).toBe(true)
    expect(viaServer).toHaveLength(0)
  })

  it('sin respuesta a tiempo es que va lenta, no un rechazo: ni por el servidor ni se recuerda', async () => {
    const direct: string[] = []
    const viaServer: unknown[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      if (input === '/api/wikidata') return viaServer.push(input), bindings([])
      direct.push(input)
      throw new DOMException('The operation timed out.', 'TimeoutError')
    })
    await expect(seriesForWorks(['OL1W'])).rejects.toMatchObject({ status: 504 })
    expect(viaServer).toHaveLength(0)
    expect(wikidataRejected()).toBe(false)
  })

  it('si la página se va (recarga), lo que el navegador corta no es un rechazo: ni se recuerda ni va por el servidor', async () => {
    const { direct, viaServer } = blocked()
    setLeaving(true)
    await expect(seriesForWorks(['OL1W'])).rejects.toMatchObject({ kind: 'aborted' })
    await expect(findWikidata('OL1W', [], ['Dune'], { background: true })).rejects.toMatchObject({ kind: 'aborted' })
    expect(direct).toHaveLength(2)
    expect(viaServer).toHaveLength(0)
    expect(wikidataRejected()).toBe(false)
  })

  it('si el servidor tampoco puede, error (Buscar lo dice)', async () => {
    blocked(() => Response.json({ error: 'busy' }, { status: 503 }))
    await expect(seriesForWorks(['OL1W'])).rejects.toMatchObject({ kind: 'server', status: 503 })
  })

  it('lo que se guarda en caché vale para las dos vías', async () => {
    const { viaServer } = blocked(() => bindings([{ w: q('Q5') }]))
    const first = await findWikidata('OL1W', [], ['Dune'])
    expect(first).toBeTruthy()
    const n = viaServer.length
    await findWikidata('OL1W', [], ['Dune'])
    expect(viaServer).toHaveLength(n)
  })
})

describe('varias obras a la vez (completar la biblioteca de 20 en 20)', () => {
  it('una sola consulta; cada fila a su obra; si una obra está en dos elementos, solo el primero', async () => {
    const { fetch, queries } = serve(() => [
      { olid: v('OL1W'), w: q('Q1'), es: v('El imperio final'), s: q('Q10'), ses: v('Nacidos de la bruma'), n: v('1'), a: q('Q100'), born: v('Estados Unidos') },
      { olid: v('OL2W'), w: q('Q2'), es: v('Nada'), a: q('Q200'), born: v('España') },
      { olid: v('OL2W'), w: q('Q99'), es: v('Otra cosa'), a: q('Q201'), born: v('Francia') },
    ])
    const map = await wikidataForWorks(['OL1W', 'OL2W', 'OL3W', 'OL1W', 'mal" } ?x {'])
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(queries[0]).toContain('"OL1W" "OL2W" "OL3W"')
    expect(queries[0]).not.toContain('?x {')
    expect(map.get('OL1W')).toMatchObject({ item: 'Q1', titleEs: 'El imperio final', series: { name: 'Nacidos de la bruma', index: '1' }, countries: ['Estados Unidos'] })
    expect(map.get('OL2W')).toMatchObject({ item: 'Q2', titleEs: 'Nada', countries: ['España'] })
    expect(map.has('OL3W')).toBe(false)
  })

  it('como mucho 20 por consulta; sin ids válidos, no pregunta', async () => {
    const { fetch, queries } = serve(() => [])
    await wikidataForWorks(Array.from({ length: 30 }, (_, i) => `OL${i + 1}W`))
    expect(queries[0]!.match(/"OL\d+W"/g)).toHaveLength(20)
    await wikidataForWorks(['nada'])
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('sin enlace directo ya sabido: solo busca por autor y título (sin la consulta del enlace)', async () => {
    const { queries } = serve((query) => (query.includes('wdt:P50 ?a') && query.includes('rdfs:label ?l') ? [{ w: q('Q7'), l: v('Dune') }] : []))
    await findWikidata('OL1W', ['Q5'], ['Dune'], {}, true)
    expect(queries.some((x) => x.includes('wdt:P648 "OL1W"'))).toBe(false)
    expect(queries).toHaveLength(2)
  })
})

describe('obras sin enlace, de varias a la vez (por autor y título)', () => {
  it('autores de 5 en 5, cada obra con su autor y su título, y los datos de todas en una consulta', async () => {
    const { queries } = serve((query) => {
      if (query.includes('wdt:P50 ?a') && query.includes('rdfs:label ?l'))
        return [
          { a: q('Q1'), w: q('Q100'), l: v('Nada') },
          // El mismo título de otro autor no vale para la obra de Q1.
          { a: q('Q2'), w: q('Q200'), l: v('Nada') },
          { a: q('Q2'), w: q('Q201'), l: v('Primera memoria') },
        ]
      if (query.includes('VALUES ?w { wd:'))
        return [
          { w: q('Q100'), es: v('Nada'), a: q('Q1'), born: v('España') },
          { w: q('Q201'), es: v('Primera memoria'), a: q('Q2'), born: v('España') },
        ]
      return []
    })
    const authors = (n: number) => Array.from({ length: n }, (_, i) => `Q${i + 1}`)
    const map = await wikidataByAuthors([
      { workId: 'OL1W', authorQids: ['Q1'], titles: ['Nada'] },
      { workId: 'OL2W', authorQids: ['Q2'], titles: ['Primera memoria'] },
      { workId: 'OL3W', authorQids: authors(7), titles: ['No está'] },
    ])
    expect(map.get('OL1W')).toMatchObject({ item: 'Q100', titleEs: 'Nada' })
    expect(map.get('OL2W')).toMatchObject({ item: 'Q201', titleEs: 'Primera memoria' })
    expect(map.get('OL3W')).toBeNull()
    // 7 autores distintos: dos consultas de obras (5 + 2) y una de datos para las dos encontradas.
    expect(queries.filter((x) => x.includes('rdfs:label ?l'))).toHaveLength(2)
    expect(queries.filter((x) => x.includes('VALUES ?w { wd:'))).toHaveLength(1)
    expect(queries).toHaveLength(3)
  })

  it('si Wikidata corta la lista (LIMIT), se pide autor por autor; un autor que solo ya llega al tope no da «no está»', async () => {
    const many = (a: string, n: number) => Array.from({ length: n }, (_, i) => ({ a: q(a), w: q(`Q${a.slice(1)}0${i}`), l: v(`Obra ${i}`) }))
    const { queries } = serve((query) => {
      const authors = [...query.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!)
      if (!query.includes('rdfs:label ?l')) return [{ w: q('Q200'), es: v('Nada') }]
      // Juntos pasan del tope: la respuesta llega cortada, sin las filas de Q2.
      if (authors.length > 1) return many('Q1', 4000)
      if (authors[0] === 'Q1') return many('Q1', 4000)
      return [{ a: q('Q2'), w: q('Q200'), l: v('Nada') }]
    })
    const cache = new Map()
    const map = await wikidataByAuthors(
      [
        { workId: 'OL1W', authorQids: ['Q1'], titles: ['No está en la lista cortada'] },
        { workId: 'OL2W', authorQids: ['Q2'], titles: ['Nada'] },
      ],
      {},
      cache,
    )
    // Q2, pedido solo, sí sale; la obra de Q1 (lista incompleta) no se da por «no está»: va por su cuenta.
    expect(map.get('OL2W')).toMatchObject({ item: 'Q200' })
    expect(map.has('OL1W')).toBe(false)
    expect(queries.filter((x) => x.includes('rdfs:label ?l'))).toHaveLength(3)
    // Lo traído queda para el resto de la pasada: la siguiente tanda no vuelve a pedir esos autores.
    await wikidataByAuthors([{ workId: 'OL3W', authorQids: ['Q2'], titles: ['Otra'] }], {}, cache)
    expect(queries.filter((x) => x.includes('rdfs:label ?l'))).toHaveLength(3)
  })
})

describe('las sagas de una búsqueda reciente', () => {
  it('no se preguntan otra vez (y un fallo no se recuerda)', async () => {
    const answer = () => new Response(JSON.stringify({ results: { bindings: [] } }), { status: 200 })
    const fetch = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 500 })).mockImplementation(async () => answer())
    vi.stubGlobal('fetch', fetch)
    await expect(seriesForWorks(['OL1W'])).rejects.toThrow()
    await seriesForWorks(['OL1W'])
    await seriesForWorks(['OL1W'])
    expect(fetch).toHaveBeenCalledTimes(2)
    // Lo de fondo no usa esa memoria.
    await seriesForWorks(['OL1W'], { background: true })
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})
