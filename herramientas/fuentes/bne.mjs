// Investigación de fuentes: qué aporta el catálogo de la BNE (SRU de catalogo.bne.es)
// a las ediciones españolas elegidas para la biblioteca real.
// Uso: node herramientas/fuentes/bne.mjs
// Solo se envía el ISBN. Una consulta por segundo. Resultado en datos/fuentes/bne.json.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'

const ROOT = new URL('../../', import.meta.url)
const IN = new URL('datos/importacion-goodreads/resultado-3-app.json', ROOT)
const REF = new URL('datos/importacion-goodreads/resultado-2-con-deteccion-comics.json', ROOT)
const CACHE = new URL('datos/fuentes/cache-bne/', ROOT)
mkdirSync(CACHE, { recursive: true })

async function sru(isbn) {
  const url = `https://catalogo.bne.es/view/sru/34BNE_INST?version=1.2&operation=searchRetrieve&maximumRecords=5&query=alma.isbn=${isbn}`
  const f = new URL(createHash('sha1').update(url).digest('hex') + '.xml', CACHE)
  if (existsSync(f)) return readFileSync(f, 'utf8')
  for (let i = 0; i < 4; i++) {
    await new Promise((s) => setTimeout(s, 1000 * (i + 1)))
    const r = await fetch(url, { headers: { 'User-Agent': 'Incipit/2.0 (investigacion de fuentes)' } }).catch(() => null)
    if (r?.ok) {
      const t = await r.text()
      writeFileSync(f, t)
      return t
    }
  }
  throw new Error('BNE no responde')
}

/** Campos MARC que interesan de cada registro. */
function parse(xml) {
  return xml.split(/<record xmlns="http:\/\/www.loc.gov\/MARC21\/slim">/).slice(1).map((rec) => {
    const field = (tag) =>
      [...rec.matchAll(new RegExp(`<datafield[^>]*tag="${tag}"[^>]*>([\\s\\S]*?)</datafield>`, 'g'))].map((m) =>
        Object.fromEntries([...m[1].matchAll(/code="(.)"[^>]*>([^<]*)</g)].map((s) => [s[1], s[2].trim()])),
      )
    const t = field('245')[0] ?? {}
    return {
      titulo: [t.a, t.b].filter(Boolean).join(' ').replace(/\s*[/:;]\s*$/, ''),
      paginas: Number(field('300')[0]?.a?.match(/(\d+)\s*p/)?.[1]) || null,
      editorial: (field('264')[0]?.b ?? field('260')[0]?.b ?? '').replace(/[,;:]\s*$/, ''),
      anio: Number((field('264')[0]?.c ?? field('260')[0]?.c ?? '').match(/\d{4}/)?.[0]) || null,
      idioma: field('041')[0]?.a ?? null,
      coleccion: field('490').map((c) => [c.a, c.v].filter(Boolean).join(' ')),
      resumen: field('520')[0]?.a ?? null,
    }
  })
}

const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
const rows = JSON.parse(readFileSync(IN, 'utf8'))
const ref = JSON.parse(readFileSync(REF, 'utf8'))
const eds = rows.filter((r, i) => !ref[i]?.comic && r.idioma === 'spa' && r.edicion?.isbn)

const out = []
for (const r of eds) {
  const recs = parse(await sru(r.edicion.isbn))
  const ol = refPages(r)
  out.push({ titulo: r.titulo, isbn: r.edicion.isbn, ol: { titulo: r.edicion.titulo, editorial: r.edicion.editorial, paginas: ol }, bne: recs[0] ?? null })
}
function refPages(r) {
  const i = rows.indexOf(r)
  return ref[i]?.principal?.isbn === r.edicion.isbn ? ref[i].principal.paginas : null
}
mkdirSync(new URL('datos/fuentes/', ROOT), { recursive: true })
writeFileSync(new URL('datos/fuentes/bne.json', ROOT), JSON.stringify(out, null, 1))

const hit = out.filter((x) => x.bne)
const spainIsbn = out.filter((x) => /^97884|^84/.test(x.isbn))
console.log(JSON.stringify({
  edicionesEspanolas: out.length,
  deEspana: spainIsbn.length,
  enLaBne: hit.length,
  enLaBneDeEspana: spainIsbn.filter((x) => x.bne).length,
  conPaginas: hit.filter((x) => x.bne.paginas).length,
  conResumen: hit.filter((x) => x.bne.resumen).length,
  tituloDistintoDeOpenLibrary: hit.filter((x) => norm(x.bne.titulo) && !norm(x.bne.titulo).startsWith(norm(x.ol.titulo).slice(0, 12)) && !norm(x.ol.titulo).startsWith(norm(x.bne.titulo).slice(0, 12))).length,
  paginasDistintas: hit.filter((x) => x.bne.paginas && x.ol.paginas && Math.abs(x.bne.paginas - x.ol.paginas) > 10).length,
  paginasSoloEnBne: hit.filter((x) => x.bne.paginas && !x.ol.paginas).length,
}, null, 1))
