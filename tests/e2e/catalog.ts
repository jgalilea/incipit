/**
 * Open Library simulado para las pruebas: un catálogo pequeño y fijo, con
 * las trampas que se vieron en la prueba real (edición en catalán con ISBN
 * 978-84, autoedición «Spanish Edition» de CreateSpace, edición ilustrada,
 * ediciones en inglés). Las portadas son SVG generados (2:3).
 */
import type { Page, Route } from '@playwright/test'
import { buildSparql } from '../../src/catalog/sparql'

interface Ed {
  key: string
  title: string
  publishers: string[]
  publish_date: string
  isbn_13?: string[]
  number_of_pages?: number
  covers?: number[]
  languages?: { key: string }[]
  physical_format?: string
  /** Sagas o colecciones de la editorial, como las escribe Open Library. */
  series?: string[]
}

interface W {
  id: string
  title: string
  author: { key: string; name: string; alternate_names?: string[] }
  year: number
  description: string
  editions: Ed[]
  /** Más texto en el que busca el buscador simulado (por ejemplo, el nombre de la saga). */
  keywords?: string
}

const ed = (n: number, e: Omit<Ed, 'key'>): Ed => ({ key: `/books/OL${n}M`, ...e })

export const WORKS: W[] = [
  {
    id: 'OL1W',
    title: 'La sombra del viento',
    author: { key: '/authors/OL1A', name: 'Carlos Ruiz Zafón' },
    year: 2001,
    description: 'Barcelona, 1945. Una madrugada, el librero Sempere lleva a su hijo Daniel al Cementerio de los Libros Olvidados.',
    editions: [
      ed(11, {
        title: 'La sombra del viento',
        publishers: ['Planeta'],
        publish_date: '2016',
        isbn_13: ['9788408163435'],
        number_of_pages: 576,
        covers: [1001],
        physical_format: 'Tapa blanda',
      }),
      ed(12, {
        title: "L'ombra del vent",
        publishers: ['Columna'],
        publish_date: '2017',
        isbn_13: ['9788466422000'],
        number_of_pages: 560,
        covers: [1002],
      }),
      ed(13, {
        title: 'The Shadow of the Wind',
        publishers: ['Penguin'],
        publish_date: '2005',
        isbn_13: ['9780143034902'],
        number_of_pages: 487,
        covers: [1003],
        languages: [{ key: '/languages/eng' }],
      }),
      ed(14, {
        title: 'La sombra del viento (Spanish Edition)',
        publishers: ['CreateSpace Independent Publishing'],
        publish_date: '2019',
        isbn_13: ['9781234567897'],
        number_of_pages: 600,
        covers: [1004],
        languages: [{ key: '/languages/spa' }],
      }),
    ],
  },
  {
    id: 'OL2W',
    title: 'Dune',
    author: { key: '/authors/OL2A', name: 'Frank Herbert' },
    year: 1965,
    description: 'Arrakis, el planeta desierto.',
    editions: [
      ed(21, {
        title: 'Dune',
        publishers: ['Debolsillo'],
        publish_date: '2019',
        isbn_13: ['9788466353779'],
        number_of_pages: 784,
        covers: [2001],
        physical_format: 'Tapa blanda',
      }),
      ed(22, {
        title: 'Dune (edición ilustrada)',
        publishers: ['Nova'],
        publish_date: '2021',
        isbn_13: ['9788418037009'],
        number_of_pages: 800,
        covers: [2002],
        physical_format: 'Tapa dura',
      }),
      ed(23, {
        title: 'Dune',
        publishers: ['Ace'],
        publish_date: '1990',
        isbn_13: ['9780441172719'],
        number_of_pages: 535,
        covers: [2003],
        languages: [{ key: '/languages/eng' }],
      }),
    ],
  },
  {
    id: 'OL3W',
    title: 'Pedro Páramo',
    author: { key: '/authors/OL3A', name: 'Juan Rulfo' },
    year: 1955,
    description: 'Vine a Comala porque me dijeron que acá vivía mi padre.',
    editions: [
      ed(31, {
        title: 'Pedro Páramo',
        publishers: ['Cátedra'],
        publish_date: '2015',
        isbn_13: ['9788437604183'],
        number_of_pages: 130,
        covers: [3001],
      }),
    ],
  },
  {
    id: 'OL5W',
    title: 'Nada',
    author: { key: '/authors/OL5A', name: 'Carmen Laforet' },
    year: 1945,
    description:
      '*Nada* es la primera novela de **Carmen Laforet**. Andrea llega a Barcelona en 1939, recién terminada la guerra, para estudiar Letras. Se instala en el piso de la calle de Aribau, con su abuela y sus tíos, una casa en ruinas donde la tensión y la miseria lo impregnan todo.\n\nGanó el primer [premio Nadal](https://es.wikipedia.org/wiki/Premio_Nadal) y retrata con una voz fresca y sombría la posguerra española y el despertar de una joven a la vida adulta. ([source][1])\n\n[1]: https://www.example.org/nada\n\n----------\nContains:\n- [Nada](https://openlibrary.org/works/OL5W)',
    editions: [
      // El buscador devuelve primero esta (como pasó con «Jurassic Park»); la principal es la de Destino.
      ed(52, {
        title: 'Nada. Edición escolar',
        publishers: ['Austral'],
        publish_date: '2010',
        isbn_13: ['9788423342000'],
        number_of_pages: 295,
        covers: [5002],
      }),
      ed(51, {
        title: 'Nada',
        publishers: ['Destino'],
        publish_date: '2020',
        isbn_13: ['9788423357000'],
        number_of_pages: 312,
        covers: [5001],
        physical_format: 'Tapa blanda',
      }),
      ed(54, {
        title: 'Nada',
        publishers: ['Booket'],
        publish_date: '2015',
        isbn_13: ['9788423350001'],
        number_of_pages: 304,
        physical_format: 'Bolsillo',
      }),
      ed(53, {
        title: 'Nada',
        publishers: ['Modern Library'],
        publish_date: '2008',
        isbn_13: ['9780812975000'],
        number_of_pages: 244,
        covers: [5003],
        languages: [{ key: '/languages/eng' }],
      }),
    ],
  },
  {
    id: 'OL4W',
    title: 'Project Hail Mary',
    author: { key: '/authors/OL4A', name: 'Andy Weir' },
    year: 2021,
    description: 'Ryland Grace despierta solo en una nave.',
    editions: [
      ed(41, {
        title: 'Project Hail Mary',
        publishers: ['Ballantine'],
        publish_date: '2021',
        isbn_13: ['9780593135204'],
        number_of_pages: 496,
        covers: [4001],
        languages: [{ key: '/languages/eng' }],
      }),
      ed(42, {
        title: 'Proyecto Hail Mary',
        publishers: ['Nova'],
        publish_date: '2021',
        isbn_13: ['9788418037122'],
        number_of_pages: 512,
        covers: [4002],
      }),
    ],
  },
  // Un autor en otro alfabeto, como lo da Open Library (en la búsqueda y en su ficha): «Лев Толстой».
  {
    id: 'OL12W',
    title: 'Guerra y paz',
    author: { key: '/authors/OL12A', name: 'Лев Толстой' },
    year: 1869,
    description: 'Rusia, 1805.',
    editions: [
      ed(121, {
        title: 'Guerra y paz',
        publishers: ['Alba'],
        publish_date: '2021',
        isbn_13: ['9788490657000'],
        number_of_pages: 1800,
        covers: [12001],
      }),
    ],
  },
  // Una saga que Wikidata no tiene: solo la traen las ediciones de Open Library (en inglés, y con una colección).
  {
    id: 'OL13W',
    title: 'A Wizard of Earthsea',
    author: { key: '/authors/OL13A', name: 'Ursula K. Le Guin' },
    year: 1968,
    description: 'Gavilán, aprendiz de mago en Terramar.',
    editions: [
      ed(131, { title: 'Un mago de Terramar', publishers: ['Minotauro'], publish_date: '2018', isbn_13: ['9788445005750'], covers: [13001], series: ['Minotauro ; 12'] }),
      ed(132, { title: 'A Wizard of Earthsea', publishers: ['Clarion'], publish_date: '2012', isbn_13: ['9780547722023'], series: ['The Earthsea Cycle, #1'] }),
      ed(133, { title: 'A Wizard of Earthsea', publishers: ['Puffin'], publish_date: '1971', isbn_13: ['9780140304770'], series: ['Earthsea Cycle #1'] }),
    ],
  },
  // Una saga con la misma obra repetida en Open Library (como «Juramentada»): la 2.ª no tiene enlace en Wikidata.
  ...(
    [
      ['OL6W', 'El camino de los reyes', 2010, 61, true],
      ['OL7W', 'Juramentada', 2017, 71, true],
      ['OL9W', 'Palabras radiantes', 2014, 91, true],
      ['OL8W', 'Juramentada', 2023, 81, true],
      // Como en Open Library: su ficha no lleva el nombre de la saga y la búsqueda no lo devuelve.
      // …y sin edición en español: llega con el título de otra (como «Rytm Wojny I»).
      ['OL10W', 'Rytm Wojny I', 2020, 101, false],
      // La misma obra que «Palabras radiantes», repetida: no se debe añadir otra vez.
      ['OL11W', 'Words of Radiance', 2014, 111, false],
    ] as const
  ).map(([id, title, year, n, inSaga]) => ({
    id,
    title,
    keywords: inSaga ? 'El archivo de las tormentas' : undefined,
    author: { key: '/authors/OL6A', name: 'Brandon Sanderson' },
    year,
    description: `${title}, de Brandon Sanderson.`,
    editions: [
      ed(n, {
        title,
        publishers: ['Nova'],
        publish_date: String(year),
        isbn_13: [`97884666${n}000`],
        number_of_pages: 1000,
        covers: [6000 + n],
      }),
    ],
  })),
]

/** Wikidata simulado: obra de Open Library → ficha (Hail Mary no está, a propósito). */
/** Sagas que solo se encuentran por título y autor (sin enlace directo a Open Library). */
const TITLE_SERIES: Record<string, { item: string; name: string; n: string }> = {
  'palabras radiantes|brandon sanderson': { item: 'Q900', name: 'El archivo de las tormentas', n: '2' },
}

export const WIKIDATA: Record<
  string,
  {
    item: string
    es?: string
    series?: { name: string; es: boolean; n?: string; item?: string }
    country: string
    wiki?: string
    summary?: string
  }
> = {
  OL6W: { item: 'Q6', series: { name: 'El archivo de las tormentas', es: true, n: '1', item: 'Q900' }, country: 'Estados Unidos' },
  OL7W: { item: 'Q7', series: { name: 'El archivo de las tormentas', es: true, n: '3', item: 'Q900' }, country: 'Estados Unidos' },
  OL1W: {
    item: 'Q1',
    es: 'La sombra del viento',
    series: { name: 'El Cementerio de los Libros Olvidados', es: true, n: '1' },
    country: 'España',
    wiki: 'La sombra del viento',
    summary:
      'La sombra del viento es una novela del escritor español Carlos Ruiz Zafón, publicada en 2001. Es la primera de la tetralogía del Cementerio de los Libros Olvidados.',
  },
  OL2W: {
    item: 'Q2',
    es: 'Dune',
    series: { name: 'Crónicas de Dune', es: true, n: '1' },
    country: 'Estados Unidos',
    wiki: 'Dune (novela)',
    summary: 'Dune es una novela de ciencia ficción de Frank Herbert, publicada en 1965.',
  },
  OL5W: {
    item: 'Q5',
    es: 'Nada',
    country: 'España',
    wiki: 'Nada (novela)',
    summary: 'Nada es la primera novela de la escritora española Carmen Laforet, ganadora del primer premio Nadal en 1944.',
  },
}

/** El «género» de Wikidata de algunas obras. Nada no tiene: sus géneros salen de la BNE. */
export const WD_GENRES: Record<string, string[]> = {
  Q1: ['novela de misterio', 'ficción histórica'],
  Q2: ['ciencia ficción', 'novela de aventuras'],
  Q6: ['literatura fantástica'],
  Q7: ['literatura fantástica'],
}

/** Ids de Wikidata de algunos autores (en su ficha de Open Library, como `remote_ids.wikidata`). */
export const AUTHOR_QIDS: Record<string, string> = { '/authors/OL6A': 'Q6000' }

/** Obras de un autor sin enlace directo en Wikidata (se encuentran por autor y título) y sus datos. */
export const BY_AUTHOR: Record<string, { label: string; details: (typeof WIKIDATA)[string] }[]> = {
  Q6000: [
    { label: 'Palabras radiantes', details: { item: 'Q9', series: { name: 'El archivo de las tormentas', es: true, n: '2', item: 'Q900' }, country: 'Estados Unidos' } },
    { label: 'El ritmo de la guerra', details: { item: 'Q10', series: { name: 'El archivo de las tormentas', es: true, n: '4', item: 'Q900' }, country: 'Estados Unidos' } },
  ],
}

/** Nombres de autores en Wikidata, por su id de Open Library (romanizados: multilingüe o inglés). */
const AUTHOR_NAMES: Record<string, string> = { OL12A: 'Leo Tolstoy' }

/** BNE simulada, por ISBN: corrige páginas (y el título, si hiciera falta). */
export const BNE: Record<string, { title: string; pages: number; publisher: string; year: number; genres?: string[]; author?: string }> = {
  '9788400000011': { title: 'La casa vacía', pages: 312, publisher: 'Marea', year: 2021, author: 'Vidal, Inés,' },
  '9788408163435': { title: 'La sombra del viento', pages: 569, publisher: 'Planeta', year: 2016 },
  '9788466353779': { title: 'Dune', pages: 784, publisher: 'Debolsillo', year: 2019 },
  '9788423357000': { title: 'Nada', pages: 320, publisher: 'Destino', year: 2020, genres: ['Novelas psicológicas'] },
}

const COLORS = ['#2347ff', '#e3260f', '#00875a', '#6b3cf5', '#ff6b1a', '#111111']

function coverSvg(id: number): string {
  const w = WORKS.find((x) => x.editions.some((e) => e.covers?.includes(id)))
  const e = w?.editions.find((x) => x.covers?.includes(id))
  const color = COLORS[id % COLORS.length]
  const title = (e?.title ?? 'Libro').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="270" viewBox="0 0 180 270"><rect width="180" height="270" fill="${color}"/><text x="14" y="40" fill="#fff" font-family="sans-serif" font-size="18" font-weight="700">${title.slice(0, 16)}</text><text x="14" y="250" fill="#fff" font-family="sans-serif" font-size="11">${w?.author.name ?? ''}</text></svg>`
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export interface CatalogLog {
  urls: string[]
}

/**
 * Explorar un tema: 130 resultados, de 40 en 40, con temas de Open Library. Uno de cada dos es ruido
 * que las reglas descartan (en «aventuras», todos menos uno de cada 40). El primero es una obra con
 * saga en Wikidata; cada página repite el final de la anterior, como hace a veces Open Library.
 * «poetry» no tiene ninguno.
 */
function themePage(raw: string, offset: number) {
  if (raw.includes('"poetry"')) return { numFound: 0, docs: [] }
  const total = 130
  const every = raw.includes('"adventure stories"') ? 40 : 2
  const good = raw.includes('"horror tales"')
    ? ['Horror', 'Horror tales']
    : raw.includes('"humor"')
      ? ['Humor', 'Humorous stories']
      : raw.includes('"adventure stories"')
        ? ['Adventure', 'Adventure stories']
        : ['Fantasy', 'Fantasy fiction']
  const doc = (i: number) => ({
    ...(i === 0
      ? { key: '/works/OL6W', title: 'El camino de los reyes', author_name: ['Brandon Sanderson'], author_key: ['OL6A'], first_publish_year: 2010 }
      : { key: `/works/OL${7000 + i}W`, title: `Del tema ${i}`, author_name: ['Autora'], first_publish_year: 2000 }),
    edition_count: 1,
    subject: i % every ? ['Cooking'] : good,
  })
  const from = offset ? offset - 2 : 0
  return { numFound: total, docs: Array.from({ length: Math.max(0, Math.min(40, total - from)) }, (_, i) => doc(from + i)) }
}

export interface MockOptions {
  /**
   * Respuestas del tamaño de las de verdad (para las medidas): temas en la búsqueda si se piden, y en las
   * ediciones, los campos que Open Library manda y la app no usa (~1 KB cada una) y 150 ediciones más.
   */
  bulky?: boolean
}

const SUBJECTS = Array.from({ length: 40 }, (_, i) => `Fiction, subject heading number ${i}`)

const bulk = (workId: string) => {
  const extra = (key: string) => ({
    type: { key: '/type/edition' },
    authors: [{ key: '/authors/OL1A' }],
    works: [{ key: `/works/${workId}` }],
    identifiers: { goodreads: ['1234567'], librarything: ['7654321'] },
    classifications: {},
    lc_classifications: ['PQ6676.U37 S66 2001'],
    dewey_decimal_class: ['863/.64'],
    source_records: ['marc:marc_loc_updates/v36.i21.records.utf8:1234567:890', `amazon:${key.slice(-8)}`, 'bwb:9781234567897'],
    table_of_contents: Array.from({ length: 6 }, (_, i) => ({ level: 0, title: `Capítulo ${i + 1} del libro`, pagenum: String(i * 30) })),
    notes: { type: '/type/text', value: 'Includes bibliographical references and index of the original work.' },
    latest_revision: 9,
    revision: 9,
    created: { type: '/type/datetime', value: '2008-04-01T03:28:50.625462' },
    last_modified: { type: '/type/datetime', value: '2024-01-12T10:00:00.000000' },
  })
  return { extra }
}

/** Intercepta Open Library y sus portadas. Devuelve el registro de peticiones. */
export async function mockOpenLibrary(page: Page, opts: MockOptions = {}): Promise<CatalogLog> {
  const log: CatalogLog = { urls: [] }
  await page.route('https://query.wikidata.org/**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('query') ?? ''
    log.urls.push(`wikidata ${q.slice(0, 80)}`)
    return json(route, wikidataAnswer(q))
  })
  // El plan B (Wikidata a través del servidor de Incipit): la misma respuesta, con la consulta que armaría el servidor.
  await page.route('**/api/wikidata', (route) => {
    const q = buildSparql(route.request().postDataJSON())
    log.urls.push(`servidor wikidata ${(q ?? '').slice(0, 80)}`)
    return q ? json(route, wikidataAnswer(q.replace(/\s+/g, ' '))) : json(route, { error: 'badRequest' }, 400)
  })
  await mockRest(page, log, opts)
  return log
}

/** La fila de detalles de una obra (saga, título, Wikipedia, país del autor). */
function detailsRow(d: (typeof WIKIDATA)[string]): Record<string, { value: string }> {
  const ent = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` })
  const row: Record<string, { value: string }> = { w: ent(d.item), a: ent(`A${d.item}`), born: { value: d.country } }
  if (d.es) row.es = { value: d.es }
  if (d.wiki) row.wiki = { value: `https://es.wikipedia.org/wiki/${encodeURIComponent(d.wiki.replace(/ /g, '_'))}` }
  if (d.series)
    Object.assign(row, {
      s: ent(d.series.item ?? `S${d.item}`),
      [d.series.es ? 'ses' : 'sen']: { value: d.series.name },
      ...(d.series.n ? { n: { value: d.series.n } } : {}),
    })
  return row
}

/** Lo que respondería Wikidata a una consulta (con los datos de arriba). */
function wikidataAnswer(q: string): { results: { bindings: unknown[] } } {
  const ent = (id: string) => ({ value: `http://www.wikidata.org/entity/${id}` })
  // Todos los tomos de una saga.
  const members = q.match(/ps:P179 wd:(Q\d+)/)
  if (members && q.includes('?olid')) {
    const tomos =
      members[1] === 'Q900'
        ? [
            ['OL6W', 'El camino de los reyes', '1'],
            ['OL9W', 'Palabras radiantes', '2'],
            ['OL7W', 'Juramentada', '3'],
            ['OL10W', 'El ritmo de la guerra', '4'],
            ['OL11W', 'Palabras radiantes', '2'],
          ]
        : []
    return {
      results: {
        bindings: tomos.map(([olid, t, n]) => ({ w: ent(`Q${olid}`), olid: { value: olid }, n: { value: n }, les: { value: t } })),
      },
    }
  }
  // Segunda pasada de Buscar: por título y autor (para «Palabras radiantes», sin enlace directo).
  const byTitle = q.match(/VALUES \(\?t \?au\) \{ (.+?) \} \?w/)
  if (byTitle) {
    const pairs = [...byTitle[1]!.matchAll(/\("([^"]+)"@(\w+) "([^"]+)"\)/g)].map((m) => ({ t: m[1]!, l: m[2]!, au: m[3]! }))
    const bindings = pairs
      .filter((p) => p.l === 'es' && TITLE_SERIES[`${p.t.toLowerCase()}|${p.au}`])
      .map((p) => {
        const sr = TITLE_SERIES[`${p.t.toLowerCase()}|${p.au}`]!
        return { t: { value: p.t }, au: { value: p.au }, s: ent(sr.item), ses: { value: sr.name }, n: { value: sr.n } }
      })
    return { results: { bindings } }
  }
  // Nombres romanizados de autores, por su id de Open Library.
  if (q.includes('?a wdt:P648 ?olid')) {
    const ids = [...q.matchAll(/"(OL\d+A)"/g)].map((m) => m[1]!)
    const bindings = ids.filter((id) => AUTHOR_NAMES[id]).map((id) => ({ olid: { value: id }, en: { value: AUTHOR_NAMES[id]! } }))
    return { results: { bindings } }
  }
  // Lo de una obra para varias a la vez (la cola de completar, de 20 en 20).
  if (q.includes('?w wdt:P648 ?olid .') && q.includes('schema:about')) {
    const ids = [...q.matchAll(/"(OL\d+W)"/g)].map((m) => m[1]!)
    return { results: { bindings: ids.filter((id) => WIKIDATA[id]).map((id) => ({ olid: { value: id }, ...detailsRow(WIKIDATA[id]!) })) } }
  }
  // Saga de varios resultados de Buscar a la vez.
  const many = q.match(/VALUES \?olid \{ ([^}]+) \}/)
  if (many) {
    const ids = [...many[1]!.matchAll(/"(OL\d+W)"/g)].map((m) => m[1]!)
    const bindings = ids.flatMap((id) => {
      const d = WIKIDATA[id]
      if (!d?.series) return []
      return [
        {
          olid: { value: id },
          s: ent(d.series.item ?? `S${d.item}`),
          [d.series.es ? 'ses' : 'sen']: { value: d.series.name },
          ...(d.series.n ? { n: { value: d.series.n } } : {}),
        },
      ]
    })
    return { results: { bindings } }
  }
  const direct = q.match(/wdt:P648 "(OL\d+W)"/)
  if (direct) {
    const d = WIKIDATA[direct[1]!]
    return { results: { bindings: d ? [{ w: ent(d.item) }] : [] } }
  }
  // El género de varios elementos.
  if (q.includes('wdt:P136')) {
    const items = [...q.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!)
    return { results: { bindings: items.flatMap((item) => (WD_GENRES[item] ?? []).map((g) => ({ w: ent(item), es: { value: g } }))) } }
  }
  // Los datos de uno o varios elementos.
  const values = q.match(/VALUES \?w \{ ((?:wd:Q\d+ ?)+) \}/)
  if (values) {
    const items = [...values[1]!.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!)
    const all = [...Object.values(WIKIDATA), ...Object.values(BY_AUTHOR).flat().map((x) => x.details)]
    return { results: { bindings: items.flatMap((item) => all.filter((d) => d.item === item).slice(0, 1).map(detailsRow)) } }
  }
  // Las obras de unos autores, con sus títulos (para las que no tienen enlace directo).
  const authors = q.match(/VALUES \?a \{ ((?:wd:Q\d+ ?)+) \} \?w wdt:P50 \?a/)
  if (authors) {
    const qids = [...authors[1]!.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]!)
    return {
      results: {
        bindings: qids.flatMap((a) => (BY_AUTHOR[a] ?? []).map((x) => ({ a: ent(a), w: ent(x.details.item), l: { value: x.label } }))),
      },
    }
  }
  return { results: { bindings: [] } }
}

async function mockRest(page: Page, log: CatalogLog, opts: MockOptions): Promise<void> {
  await page.route('https://es.wikipedia.org/api/rest_v1/page/summary/**', (route) => {
    const title = decodeURIComponent(route.request().url().split('/summary/')[1]!).replace(/_/g, ' ')
    const d = Object.values(WIKIDATA).find((x) => x.wiki === title)
    return d?.summary ? json(route, { type: 'standard', title, extract: d.summary }) : json(route, { title: 'Not found' }, 404)
  })
  await page.route('https://catalogo.bne.es/**', (route) => {
    const isbn = new URL(route.request().url()).searchParams.get('query')?.replace('alma.isbn=', '') ?? ''
    log.urls.push(`bne ${isbn}`)
    const b = BNE[isbn]
    const df = (tag: string, subs: Record<string, string>) =>
      `<datafield tag="${tag}" ind1=" " ind2=" ">${Object.entries(subs)
        .map(([c, v]) => `<subfield code="${c}">${v}</subfield>`)
        .join('')}</datafield>`
    const body = b
      ? `<searchRetrieveResponse><numberOfRecords>1</numberOfRecords><records><record><recordData><record xmlns="http://www.loc.gov/MARC21/slim">${b.author ? df('100', { a: b.author }) : ''}${df('245', { a: `${b.title} /` })}${df('264', { b: `${b.publisher},`, c: String(b.year) })}${df('300', { a: `${b.pages} páginas` })}${(b.genres ?? []).map((g) => df('655', { a: g })).join('')}</record></recordData></record></records></searchRetrieveResponse>`
      : '<searchRetrieveResponse><numberOfRecords>0</numberOfRecords></searchRetrieveResponse>'
    return route.fulfill({ status: 200, contentType: 'text/xml', headers: { 'access-control-allow-origin': '*' }, body })
  })
  await page.route('https://covers.openlibrary.org/**', (route) => {
    const id = Number(
      route
        .request()
        .url()
        .match(/\/b\/id\/(\d+)-/)?.[1],
    )
    return route.fulfill({ status: 200, contentType: 'image/svg+xml', headers: { 'access-control-allow-origin': '*' }, body: coverSvg(id) })
  })
  await page.route('https://openlibrary.org/**', (route) => {
    const url = new URL(route.request().url())
    log.urls.push(url.pathname + url.search)
    const p = url.pathname
    if (p === '/search.json') {
      const raw = url.searchParams.get('q') ?? ''
      if (raw.startsWith('subject:')) return json(route, themePage(raw, Number(url.searchParams.get('offset') ?? 0)))
      const q = norm(raw)
      const keys = raw.startsWith('key:') ? [...raw.matchAll(/\/works\/(OL\d+W)/g)].map((k) => k[1]!) : null
      const hits = WORKS.filter((w) => {
        if (keys) return keys.includes(w.id)
        const words = q.split(/\s+/).filter((x) => x.length > 2)
        const hay = norm(
          `${w.title} ${w.author.name} ${w.keywords ?? ''} ${w.editions.map((e) => `${e.title} ${e.isbn_13?.join(' ')}`).join(' ')}`,
        )
        return words.length > 0 && words.every((x) => hay.includes(x.replace(/^isbn/, '')))
      })
      return json(route, {
        numFound: hits.length,
        docs: hits.map((w) => {
          const subject = opts.bulky && url.searchParams.get('fields')?.split(',').includes('subject') ? { subject: SUBJECTS } : {}
          const es = w.editions.find((e) => /^97884/.test(e.isbn_13?.[0] ?? '') && !/Columna/.test(e.publishers[0]!)) ?? w.editions[0]!
          return {
            ...subject,
            key: `/works/${w.id}`,
            title: w.title,
            author_name: [w.author.name],
            author_key: [w.author.key.replace('/authors/', '')],
            first_publish_year: w.year,
            edition_count: w.editions.length,
            cover_i: w.editions[0]!.covers?.[0],
            editions: {
              numFound: 1,
              docs: [
                { key: es.key, title: es.title, cover_i: es.covers?.[0], isbn: es.isbn_13, publisher: es.publishers, language: ['spa'] },
              ],
            },
          }
        }),
      })
    }
    let m = p.match(/^\/works\/(OL\d+W)\/editions\.json$/)
    if (m) {
      const w = WORKS.find((x) => x.id === m![1])
      const offset = Number(url.searchParams.get('offset') ?? 0)
      let entries: object[] = (w?.editions ?? []).map((e) => ({ ...e, works: [{ key: `/works/${w!.id}` }] }))
      if (opts.bulky && w) {
        const { extra } = bulk(w.id)
        const more = Array.from({ length: 150 }, (_, i) => ({
          key: `/books/OL${900_000 + i}M`,
          title: `${w.title} (another edition ${i})`,
          publishers: ['Some Publisher'],
          publish_date: String(1970 + (i % 50)),
          isbn_13: [`9780${String(100_000_000 + i)}`],
          number_of_pages: 300 + i,
          languages: [{ key: '/languages/eng' }],
        }))
        entries = [...entries, ...more].map((e) => ({ ...extra((e as { key: string }).key), ...e }))
      }
      return json(route, { size: entries.length, entries: offset ? [] : entries })
    }
    m = p.match(/^\/works\/(OL\d+W)\.json$/)
    if (m) {
      const w = WORKS.find((x) => x.id === m![1])
      if (!w) return json(route, { error: 'notfound' }, 404)
      return json(route, {
        key: `/works/${w.id}`,
        title: w.title,
        authors: [{ author: { key: w.author.key } }],
        description: w.description,
        first_publish_date: String(w.year),
        covers: w.editions[0]!.covers,
      })
    }
    m = p.match(/^\/authors\/(OL\d+A)\.json$/)
    if (m) {
      const w = WORKS.find((x) => x.author.key === `/authors/${m![1]}`)
      const qid = AUTHOR_QIDS[`/authors/${m[1]}`]
      return w
        ? json(route, { name: w.author.name, alternate_names: w.author.alternate_names ?? [], ...(qid ? { remote_ids: { wikidata: qid } } : {}) })
        : json(route, {}, 404)
    }
    m = p.match(/^\/isbn\/(\d+)\.json$/)
    if (m) {
      for (const w of WORKS) {
        const e = w.editions.find((x) => x.isbn_13?.includes(m![1]!))
        if (e) return json(route, { ...e, works: [{ key: `/works/${w.id}` }] })
      }
      return json(route, { error: 'notfound' }, 404)
    }
    return json(route, { error: 'notfound' }, 404)
  })
}
