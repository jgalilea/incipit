import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { matchBook } from './match'
import type { OLAuthor, OLEdition, OLSearchDoc, OLWork } from './openLibrary'

// Las portadas se miden con <img>, que no existe en Node: se dan por buenas salvo que la prueba diga otra cosa.
const coverOk = vi.hoisted(() => ({ fn: async (_id: number) => true }))
vi.mock('./covers', () => ({ checkCover: (id: number) => coverOk.fn(id) }))

/* ---------------------------------------------- catálogo simulado pequeño */

interface Catalog {
  isbn?: Record<string, OLEdition>
  search?: OLSearchDoc[]
  works?: Record<string, OLWork>
  authors?: Record<string, OLAuthor>
  editions?: Record<string, OLEdition[]>
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
const notFound = () => new Response('', { status: 404 })

/** Simula Open Library y guarda las direcciones pedidas. */
function serve(c: Catalog) {
  const urls: URL[] = []
  const fetch = vi.fn(async (input: string) => {
    const url = new URL(input)
    urls.push(url)
    if (url.hostname !== 'openlibrary.org') return notFound()
    let m: RegExpMatchArray | null
    if ((m = url.pathname.match(/^\/isbn\/(\w+)\.json$/))) return c.isbn?.[m[1]!] ? json(c.isbn[m[1]!]) : notFound()
    if (url.pathname === '/search.json') return json({ numFound: c.search?.length ?? 0, docs: c.search ?? [] })
    if ((m = url.pathname.match(/^\/works\/(OL\d+W)\/editions\.json$/))) return json({ entries: c.editions?.[m[1]!] ?? [] })
    if ((m = url.pathname.match(/^\/works\/(OL\d+W)\.json$/))) return c.works?.[m[1]!] ? json(c.works[m[1]!]) : notFound()
    if ((m = url.pathname.match(/^\/authors\/(OL\d+A)\.json$/))) return c.authors?.[m[1]!] ? json(c.authors[m[1]!]) : notFound()
    return notFound()
  })
  vi.stubGlobal('fetch', fetch)
  return { fetch, urls }
}

const lang = (code: string) => [{ key: `/languages/${code}` }]

const sanderson: OLAuthor = { name: 'Brandon Sanderson', personal_name: 'Brandon Sanderson' }
const work = (id: string, title: string, author = 'OL1A', extra: Partial<OLWork> = {}): OLWork => ({
  key: `/works/${id}`,
  title,
  authors: author ? [{ author: { key: `/authors/${author}` } }] : [],
  first_publish_date: '2006',
  ...extra,
})
const esEdition = (id: string, workId: string, over: Partial<OLEdition> = {}): OLEdition => ({
  key: `/books/${id}`,
  title: 'El imperio final',
  publishers: ['Nova'],
  publish_date: '2016',
  isbn_13: ['9788466658898'],
  number_of_pages: 672,
  covers: [11],
  works: [{ key: `/works/${workId}` }],
  ...over,
})
const enEdition = (id: string, workId: string, over: Partial<OLEdition> = {}): OLEdition => ({
  key: `/books/${id}`,
  title: 'The Final Empire',
  publishers: ['Tor'],
  publish_date: '2006',
  isbn_13: ['9780765311788'],
  number_of_pages: 541,
  covers: [22],
  languages: lang('eng'),
  works: [{ key: `/works/${workId}` }],
  ...over,
})
const doc = (id: string, title: string, author: string, over: Partial<OLSearchDoc> = {}): OLSearchDoc => ({
  key: `/works/${id}`,
  title,
  author_name: [author],
  edition_count: 10,
  ...over,
})

/** La obra de Sanderson con una edición española y una inglesa. */
const mistborn = (): Catalog => ({
  works: { OL1W: work('OL1W', 'The Final Empire') },
  authors: { OL1A: sanderson },
  editions: { OL1W: [enEdition('OL10M', 'OL1W'), esEdition('OL11M', 'OL1W')] },
})

beforeEach(async () => {
  await db.delete()
  await db.open()
  coverOk.fn = async () => true
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('emparejar por ISBN', () => {
  it('encuentra la obra por el ISBN y elige la edición española: confianza alta', async () => {
    const c = mistborn()
    c.isbn = { '9788466658898': esEdition('OL11M', 'OL1W') }
    const { urls } = serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', isbn: '9788466658898' })
    expect(r.found).toBe(true)
    if (!r.found) return
    expect(r).toMatchObject({ workId: 'OL1W', via: 'isbn', confidence: 'high', language: 'spa', fellBackToOriginal: false })
    expect(r.authors).toEqual(['Brandon Sanderson'])
    expect(r.main?.edition.key).toBe('/books/OL11M')
    expect(r.editions).toHaveLength(2)
    // Por ISBN no hace falta buscar.
    expect(urls.some((u) => u.pathname === '/search.json')).toBe(false)
  })

  it('un autor que Open Library da en otro alfabeto llega romanizado (sin Wikidata, con su nombre personal)', async () => {
    const c = mistborn()
    c.isbn = { '9788466658898': esEdition('OL11M', 'OL1W') }
    c.authors = { OL1A: { name: 'Фёдор Достоевский', personal_name: 'Dostoyevsky, Fyodor' } }
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Fyodor Dostoyevsky', isbn: '9788466658898' })
    expect(r.found && r.authors).toEqual(['Fyodor Dostoyevsky'])
  })

  it('si la obra no tiene autor, el ISBN basta', async () => {
    const c = mistborn()
    c.works = { OL1W: work('OL1W', 'The Final Empire', '') }
    c.isbn = { '9788466658898': esEdition('OL11M', 'OL1W') }
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', isbn: '9788466658898' })
    expect(r.found && r.confidence).toBe('high')
  })

  it('por ISBN, aunque el número de tomo no salga en el título, la confianza sigue alta', async () => {
    const c = mistborn()
    c.isbn = { '9788466658898': esEdition('OL11M', 'OL1W') }
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', isbn: '9788466658898', seriesIndex: '7' })
    expect(r.found && r.confidence).toBe('high')
  })

  it('si el ISBN no está en Open Library, busca por título y autor', async () => {
    const c = mistborn()
    c.search = [doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    const { urls } = serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', isbn: '9788400000000' })
    expect(r.found && r.via).toBe('search')
    expect(urls.some((u) => u.pathname === '/isbn/9788400000000.json')).toBe(true)
  })
})

describe('emparejar por título y autor', () => {
  it('busca con lang=es y solo envía el título y el autor', async () => {
    const c = mistborn()
    c.search = [doc('OL9W', 'Otra cosa', 'Alguien'), doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    const { urls } = serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson' })
    expect(r.found && r.workId).toBe('OL1W')
    expect(r.found && r.via).toBe('search')
    expect(r.found && r.confidence).toBe('high')
    const search = urls.find((u) => u.pathname === '/search.json')!
    expect(search.searchParams.get('q')).toBe('El imperio final Brandon Sanderson')
    expect(search.searchParams.get('lang')).toBe('es')
    expect(urls.every((u) => u.hostname === 'openlibrary.org')).toBe(true)
  })

  it('compara también con los títulos de sus ediciones en español', async () => {
    const c = mistborn()
    c.search = [
      doc('OL1W', 'The Final Empire', 'Brandon Sanderson', { editions: { docs: [{ key: '/books/OL11M', title: 'El imperio final' }] } }),
    ]
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson' })
    expect(r.found && r.confidence).toBe('high')
  })

  it('título parecido pero no igual: confianza media', async () => {
    const c = mistborn()
    c.search = [doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    serve(c)
    const r = await matchBook({ title: 'El imperio final (Mistborn)', author: 'Brandon Sanderson' })
    expect(r.found && r.confidence).toBe('medium')
  })

  it('título muy distinto: confianza baja', async () => {
    const c = mistborn()
    c.search = [doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    serve(c)
    const r = await matchBook({ title: 'Nacidos de la bruma: el imperio final, edición especial', author: 'Brandon Sanderson' })
    expect(r.found && r.confidence).toBe('low')
  })

  it('si el autor no coincide, la confianza es baja aunque el título sea exacto', async () => {
    const c = mistborn()
    c.authors = { OL1A: { name: 'Otra Persona' } }
    c.search = [doc('OL1W', 'El imperio final', 'Otra Persona')]
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson' })
    expect(r.found && r.confidence).toBe('low')
  })

  it('reconoce al autor por sus nombres alternativos', async () => {
    const c: Catalog = {
      works: { OL5W: work('OL5W', 'Crime and Punishment', 'OL5A') },
      authors: { OL5A: { name: 'Fyodor Dostoyevsky', alternate_names: ['Фёдор Достоевский', 'Fiódor Dostoievski'] } },
      editions: { OL5W: [esEdition('OL50M', 'OL5W', { title: 'Crimen y castigo' })] },
      search: [doc('OL5W', 'Crimen y castigo', 'Fyodor Dostoyevsky')],
    }
    serve(c)
    const r = await matchBook({ title: 'Crimen y castigo', author: 'Fiódor Dostoievski' })
    expect(r.found && r.confidence).toBe('high')
    expect(r.found && r.authors).toEqual(['Fyodor Dostoyevsky'])
  })

  it('el autor también vale si sale en la mención de autoría de la obra', async () => {
    const c = mistborn()
    c.works = { OL1W: work('OL1W', 'El imperio final', '', { by_statement: 'Brandon Sanderson ; traducción de Rafael Marín' }) }
    c.search = [doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson' })
    expect(r.found && r.confidence).toBe('high')
  })

  it('el año original desempata entre obras con el mismo título', async () => {
    const c = mistborn()
    c.works!.OL2W = work('OL2W', 'Dune', 'OL1A')
    c.editions!.OL2W = []
    c.search = [
      doc('OL2W', 'El imperio final', 'Brandon Sanderson', { edition_count: 50, first_publish_year: 2020 }),
      doc('OL1W', 'El imperio final', 'Brandon Sanderson', { edition_count: 1, first_publish_year: 2006 }),
    ]
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', originalYear: 2006 })
    expect(r.found && r.workId).toBe('OL1W')
  })

  it('tomo de una saga cuyo número no aparece en el título: baja a confianza media', async () => {
    const c = mistborn()
    c.search = [doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', seriesIndex: '2' })
    expect(r.found && r.confidence).toBe('medium')
    // Con el número en el título, sigue alta.
    const c2 = mistborn()
    c2.works = { OL1W: work('OL1W', 'Mistborn 1') }
    c2.search = [doc('OL1W', 'El imperio final', 'Brandon Sanderson')]
    serve(c2)
    await db.delete()
    await db.open()
    const r2 = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', seriesIndex: '1' })
    expect(r2.found && r2.confidence).toBe('high')
  })

  it('sin resultados de búsqueda, no encontrado', async () => {
    serve({ search: [] })
    expect(await matchBook({ title: 'Un libro que no existe', author: 'Nadie Ninguno' })).toEqual({ found: false })
  })

  it('si la obra no existe (404), no encontrado', async () => {
    serve({ search: [doc('OL404W', 'Fantasma', 'Nadie')] })
    expect(await matchBook({ title: 'Fantasma', author: 'Nadie' })).toEqual({ found: false })
  })
})

describe('obra ya conocida', () => {
  it('no busca ni pide el ISBN: va directa a la obra, con confianza alta', async () => {
    const c = mistborn()
    c.authors = { OL1A: { name: 'Otra Persona' } }
    const { urls } = serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', isbn: '9788466658898', workId: 'OL1W' })
    expect(r.found && r.via).toBe('known')
    expect(r.found && r.confidence).toBe('high')
    expect(urls.some((u) => u.pathname.startsWith('/isbn/') || u.pathname === '/search.json')).toBe(false)
  })
})

describe('idioma de la edición', () => {
  it('sin edición en español, elige la del idioma original y lo indica', async () => {
    const c = mistborn()
    c.editions = { OL1W: [enEdition('OL10M', 'OL1W'), enEdition('OL12M', 'OL1W', { physical_format: 'Kindle Edition' })] }
    serve(c)
    const r = await matchBook({ title: 'The Final Empire', author: 'Brandon Sanderson', workId: 'OL1W' })
    expect(r.found && r.fellBackToOriginal).toBe(true)
    expect(r.found && r.language).toBe('eng')
    expect(r.found && r.main?.edition.key).toBe('/books/OL10M')
  })

  it('si se pide el idioma original, lo elige aunque haya edición española', async () => {
    serve(mistborn())
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', workId: 'OL1W', language: 'original' })
    expect(r.found && r.language).toBe('eng')
    expect(r.found && r.fellBackToOriginal).toBe(false)
    expect(r.found && r.main?.edition.key).toBe('/books/OL10M')
  })

  it('sin ediciones útiles, se encuentra la obra pero sin edición principal', async () => {
    const c = mistborn()
    c.editions = { OL1W: [] }
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', workId: 'OL1W' })
    expect(r.found).toBe(true)
    expect(r.found && r.main).toBeUndefined()
    expect(r.found && r.language).toBeUndefined()
    expect(r.found && r.fellBackToOriginal).toBe(false)
  })

  it('comprueba la portada de la edición elegida', async () => {
    coverOk.fn = async (id) => id !== 11
    const c = mistborn()
    c.editions = { OL1W: [esEdition('OL11M', 'OL1W'), esEdition('OL13M', 'OL1W', { covers: [33], number_of_pages: undefined })] }
    serve(c)
    const r = await matchBook({ title: 'El imperio final', author: 'Brandon Sanderson', workId: 'OL1W' })
    expect(r.found && r.main?.edition.key).toBe('/books/OL13M')
  })
})
