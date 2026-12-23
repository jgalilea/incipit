// Investigación de fuentes: qué aporta Wikidata a la biblioteca real.
// Uso: node herramientas/fuentes/wikidata.mjs
// Lee datos/importacion-goodreads/resultado-3-app.json (obras de Open Library ya emparejadas)
// y pregunta a Wikidata, por lotes, por las obras con ese «Open Library ID» (P648).
// Solo se envían ids de Open Library. Resultado en datos/fuentes/wikidata.json; aquí, solo totales.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

const ROOT = new URL('../../', import.meta.url)
const IN = new URL('datos/importacion-goodreads/resultado-3-app.json', ROOT)
const REF = new URL('datos/importacion-goodreads/resultado-2-con-deteccion-comics.json', ROOT)
const OUT_DIR = new URL('datos/fuentes/', ROOT)
const CACHE = new URL('datos/fuentes/cache/', ROOT)
mkdirSync(CACHE, { recursive: true })
const UA = 'Incipit/2.0 (investigacion de fuentes)'

async function sparql(query) {
  const f = new URL(createHash('sha1').update(query).digest('hex') + '.json', CACHE)
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'))
  for (let i = 0; i < 4; i++) {
    const r = await fetch('https://query.wikidata.org/sparql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': UA },
      body: new URLSearchParams({ query }),
    })
    if (r.ok) {
      const j = await r.json()
      writeFileSync(f, JSON.stringify(j))
      return j
    }
    await new Promise((s) => setTimeout(s, 3000 * (i + 1)))
  }
  throw new Error('Wikidata no responde')
}

const rows = JSON.parse(readFileSync(IN, 'utf8'))
const ref = JSON.parse(readFileSync(REF, 'utf8'))
const books = rows.map((r, i) => ({ ...r, comic: ref[i]?.comic, goodreadsSeries: ref[i]?.saga })).filter((r) => r.obra && !r.comic)
const ids = [...new Set(books.map((b) => b.obra))]

const found = new Map()
for (let i = 0; i < ids.length; i += 60) {
  const values = ids.slice(i, i + 60).map((id) => `"${id}"`).join(' ')
  const q = `SELECT ?ol ?w ?es ?en ?s ?ses ?smul ?sen ?n ?wiki ?country WHERE {
    VALUES ?ol { ${values} }
    ?w wdt:P648 ?ol .
    OPTIONAL { ?w rdfs:label ?es FILTER(lang(?es) = "es") }
    OPTIONAL { ?w rdfs:label ?en FILTER(lang(?en) = "en") }
    OPTIONAL { ?w p:P179 ?st . ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
               OPTIONAL { ?s rdfs:label ?ses FILTER(lang(?ses) = "es") }
               OPTIONAL { ?s rdfs:label ?smul FILTER(lang(?smul) = "mul") }
               OPTIONAL { ?s rdfs:label ?sen FILTER(lang(?sen) = "en") } }
    OPTIONAL { ?wiki schema:about ?w ; schema:isPartOf <https://es.wikipedia.org/> }
    OPTIONAL { ?w wdt:P50 ?a . ?a wdt:P27 ?c . ?c rdfs:label ?country FILTER(lang(?country) = "es") }
  }`
  const j = await sparql(q)
  for (const b of j.results.bindings) {
    const ol = b.ol.value
    const e = found.get(ol) ?? { item: b.w.value.split('/').pop(), es: b.es?.value, en: b.en?.value, wiki: b.wiki?.value, series: new Map(), countries: new Set() }
    if (b.s) e.series.set(b.s.value.split('/').pop(), { es: b.ses?.value, mul: b.smul?.value, en: b.sen?.value, n: b.n?.value })
    if (b.country) e.countries.add(b.country.value)
    found.set(ol, e)
  }
}

// Segundo camino, para las obras sin enlace directo: el autor en Wikidata
// (Open Library guarda a menudo su id) y, entre sus obras, la del mismo título.
const OL_CACHE = new URL('datos/importacion-goodreads/cache/', ROOT)
const OL_CACHE2 = new URL('datos/importacion-goodreads/cache-v2/', ROOT)
function olCached(url) {
  const k = createHash('sha1').update(url).digest('hex') + '.json'
  for (const d of [OL_CACHE, OL_CACHE2]) {
    const f = new URL(k, d)
    if (existsSync(f)) { const t = readFileSync(f, 'utf8'); return t === 'null' ? null : JSON.parse(t) }
  }
  return undefined
}
async function ol(url) {
  const c = olCached(url)
  if (c !== undefined) return c
  const r = await fetch(url, { headers: { 'User-Agent': UA } })
  return r.ok ? r.json() : null
}
const norm = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const viaAuthor = new Map()
const missing = books.filter((b) => !found.has(b.obra))
const authorQid = new Map()
for (const b of missing) {
  const w = await ol(`https://openlibrary.org/works/${b.obra}.json`)
  const key = w?.authors?.[0]?.author?.key
  if (!key) continue
  if (!authorQid.has(key)) {
    const a = await ol(`https://openlibrary.org${key}.json`)
    authorQid.set(key, a?.remote_ids?.wikidata ?? null)
  }
  const q = authorQid.get(key)
  if (q) viaAuthor.set(b.obra, { qid: q, titles: [norm(b.titulo.replace(/\s*\(.*\)\s*$/, '')), norm(b.edicion?.titulo ?? ''), norm(w?.title ?? '')].filter(Boolean) })
}
const qids = [...new Set([...viaAuthor.values()].map((v) => v.qid))]
const worksByAuthor = new Map()
for (let i = 0; i < qids.length; i += 40) {
  const values = qids.slice(i, i + 40).map((q) => `wd:${q}`).join(' ')
  const j = await sparql(`SELECT ?a ?w ?l WHERE { VALUES ?a { ${values} } ?w wdt:P50 ?a . ?w rdfs:label ?l FILTER(lang(?l) IN ("es","en","fr","de","it","pt","ja","ru")) }`)
  for (const b of j.results.bindings) {
    const a = b.a.value.split('/').pop()
    const list = worksByAuthor.get(a) ?? []
    list.push({ w: b.w.value.split('/').pop(), l: norm(b.l.value) })
    worksByAuthor.set(a, list)
  }
}
const matched = new Map()
for (const [obra, v] of viaAuthor) {
  const hit = (worksByAuthor.get(v.qid) ?? []).find((x) => v.titles.includes(x.l))
  if (hit) matched.set(obra, hit.w)
}
const items = [...new Set(matched.values())]
for (let i = 0; i < items.length; i += 60) {
  const values = items.slice(i, i + 60).map((q) => `wd:${q}`).join(' ')
  const j = await sparql(`SELECT ?w ?es ?en ?s ?ses ?smul ?sen ?n ?wiki ?country WHERE {
    VALUES ?w { ${values} }
    OPTIONAL { ?w rdfs:label ?es FILTER(lang(?es) = "es") }
    OPTIONAL { ?w rdfs:label ?en FILTER(lang(?en) = "en") }
    OPTIONAL { ?w p:P179 ?st . ?st ps:P179 ?s . OPTIONAL { ?st pq:P1545 ?n }
               OPTIONAL { ?s rdfs:label ?ses FILTER(lang(?ses) = "es") }
               OPTIONAL { ?s rdfs:label ?smul FILTER(lang(?smul) = "mul") }
               OPTIONAL { ?s rdfs:label ?sen FILTER(lang(?sen) = "en") } }
    OPTIONAL { ?wiki schema:about ?w ; schema:isPartOf <https://es.wikipedia.org/> }
    OPTIONAL { ?w wdt:P50 ?a . ?a wdt:P27 ?c . ?c rdfs:label ?country FILTER(lang(?country) = "es") }
  }`)
  const byItem = new Map()
  for (const b of j.results.bindings) {
    const it = b.w.value.split('/').pop()
    const e = byItem.get(it) ?? { item: it, es: b.es?.value, en: b.en?.value, wiki: b.wiki?.value, series: new Map(), countries: new Set(), viaAutor: true }
    if (b.s) e.series.set(b.s.value.split('/').pop(), { es: b.ses?.value, mul: b.smul?.value, en: b.sen?.value, n: b.n?.value })
    if (b.country) e.countries.add(b.country.value)
    byItem.set(it, e)
  }
  for (const [obra, it] of matched) if (byItem.has(it)) found.set(obra, byItem.get(it))
}
console.error(`segundo camino: ${missing.length} sin enlace, ${viaAuthor.size} con autor en Wikidata, ${matched.size} obra encontrada por título`)

const result = books.map((b) => {
  const e = found.get(b.obra)
  return {
    titulo: b.titulo,
    obra: b.obra,
    sagaGoodreads: b.goodreadsSeries ?? null,
    wikidata: e
      ? { item: e.item, viaAutor: !!e.viaAutor, es: e.es ?? null, en: e.en ?? null, wikipediaEs: e.wiki ?? null, sagas: [...e.series.values()], paises: [...e.countries] }
      : null,
  }
})
mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(new URL('wikidata.json', OUT_DIR), JSON.stringify(result, null, 1))

const withWd = result.filter((r) => r.wikidata)
const inSeriesGR = result.filter((r) => r.sagaGoodreads)
console.log(JSON.stringify({
  libros: result.length,
  enWikidata: withWd.length,
  porEnlaceDirecto: withWd.filter((r) => !r.wikidata.viaAutor).length,
  porAutorYTitulo: withWd.filter((r) => r.wikidata.viaAutor).length,
  tituloEnEspanol: withWd.filter((r) => r.wikidata.es).length,
  articuloWikipediaEs: withWd.filter((r) => r.wikidata.wikipediaEs).length,
  paisDelAutor: withWd.filter((r) => r.wikidata.paises.length).length,
  saga: {
    enGoodreads: inSeriesGR.length,
    enWikidata: withWd.filter((r) => r.wikidata.sagas.length).length,
    goodreadsYWikidata: inSeriesGR.filter((r) => r.wikidata?.sagas.length).length,
    conNumero: withWd.filter((r) => r.wikidata.sagas.some((s) => s.n)).length,
    nombreEnEspanol: withWd.filter((r) => r.wikidata.sagas.some((s) => s.es)).length,
    // Desde 2025 muchos nombres solo están como etiqueta multilingüe (mul): «Harry Potter».
    nombreEspanolOMultilingue: withWd.filter((r) => r.wikidata.sagas.some((s) => s.es || s.mul)).length,
    conAlgunNombre: withWd.filter((r) => r.wikidata.sagas.some((s) => s.es || s.mul || s.en)).length,
    soloEnWikidata: withWd.filter((r) => r.wikidata.sagas.length && !r.sagaGoodreads).length,
    variasSagas: withWd.filter((r) => r.wikidata.sagas.length > 1).length,
  },
}, null, 1))
