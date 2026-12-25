// Medición de géneros: qué dan para cada libro de la biblioteca real Wikidata (su «género», P136),
// Open Library (los temas de la obra) y la BNE (campos 655 y 653).
// Uso: node herramientas/fuentes/generos.mjs
// Lee datos/fuentes/wikidata.json, datos/importacion-goodreads/resultado-3-app.json y las cachés de
// Open Library y la BNE. A Wikidata solo se envían ids de sus elementos. Guarda en datos/ (fuera de
// git) lo recogido por libro, que usa la prueba de cobertura:
//   REAL_GENRES=1 npx vitest run src/catalog/genres-real.test.ts
// Aquí solo se muestran totales.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const ROOT = new URL('../../', import.meta.url)
const data = (path) => new URL(`datos/${path}`, ROOT)
const json = (path) => JSON.parse(readFileSync(data(path), 'utf8'))
const sha = (s) => createHash('sha1').update(s).digest('hex')
const UA = 'Incipit/2.0 (investigacion de fuentes)'

const wikidata = json('fuentes/wikidata.json')
const matched = json('importacion-goodreads/resultado-3-app.json')

// Los géneros de Wikidata de todos los elementos, de 60 en 60 (guardados: no se vuelven a pedir).
const CACHE = data('fuentes/wikidata-generos.json')
let rows = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : null
if (!rows) {
  rows = []
  const items = [...new Set(wikidata.map((b) => b.wikidata?.item).filter(Boolean))]
  for (let i = 0; i < items.length; i += 60) {
    const query = `SELECT ?w ?g ?es ?en WHERE { VALUES ?w { ${items.slice(i, i + 60).map((x) => `wd:${x}`).join(' ')} } ?w wdt:P136 ?g . OPTIONAL{?g rdfs:label ?es FILTER(lang(?es)="es")} OPTIONAL{?g rdfs:label ?en FILTER(lang(?en)="en")} }`
    const res = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query)}`, {
      headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA },
    })
    if (!res.ok) throw new Error(`Wikidata ${res.status}`)
    rows.push(...(await res.json()).results.bindings.map((r) => ({ ...r, p: { value: 'P136' } })))
    await new Promise((r) => setTimeout(r, 5000))
  }
  writeFileSync(CACHE, JSON.stringify(rows))
}
const genres = {}
for (const r of rows) {
  if (r.p && !r.p.value.endsWith('P136')) continue
  const item = r.w.value.split('/').pop()
  ;(genres[item] ??= new Set()).add(r.es?.value ?? r.en?.value ?? r.g.value)
}

const openLibrary = (url) => {
  for (const dir of ['cache', 'cache-v2']) {
    const file = data(`importacion-goodreads/${dir}/${sha(url)}.json`)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  }
}

/** Campos 655 y 653 del primer registro de la BNE guardado para un ISBN (bne.mjs). */
const bne = (isbn) => {
  const url = `https://catalogo.bne.es/view/sru/34BNE_INST?version=1.2&operation=searchRetrieve&maximumRecords=5&query=alma.isbn=${isbn}`
  const file = data(`fuentes/cache-bne/${sha(url)}.xml`)
  if (!isbn || !existsSync(file)) return null
  const record = readFileSync(file, 'utf8').split(/<record xmlns="http:\/\/www.loc.gov\/MARC21\/slim">/)[1]
  if (!record) return null
  const field = (tag) =>
    [...record.matchAll(new RegExp(`<datafield[^>]*tag="${tag}"[^>]*>([\\s\\S]*?)</datafield>`, 'g'))]
      .map((m) => m[1].match(/code="a"[^>]*>([^<]*)/)?.[1])
      .filter(Boolean)
  return { 653: field('653'), 655: field('655') }
}

const out = wikidata.map((b) => ({
  t: b.titulo,
  ol: openLibrary(`https://openlibrary.org/works/${b.obra}.json`)?.subjects ?? [],
  p136: [...(genres[b.wikidata?.item] ?? [])],
  bne: bne(matched.find((x) => x.obra === b.obra)?.edicion?.isbn),
}))
writeFileSync(data('fuentes/generos.json'), JSON.stringify(out, null, 1))

const count = (ok) => out.filter(ok).length
const hasBne = (b) => !!(b.bne && (b.bne['655'].length || b.bne['653'].length))
console.log({
  libros: out.length,
  conTemasDeOpenLibrary: count((b) => b.ol.length),
  conGeneroEnWikidata: count((b) => b.p136.length),
  conMateriasEnLaBne: count(hasBne),
  conAlgo: count((b) => b.ol.length || b.p136.length || hasBne(b)),
})
