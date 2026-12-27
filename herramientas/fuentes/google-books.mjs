// Investigación de fuentes: qué aporta Google Books a la biblioteca de Open Library ya emparejada
// (ediciones en español, portadas, páginas y sinopsis en español).
// Uso: GOOGLE_BOOKS_KEY=… node herramientas/fuentes/google-books.mjs [--limite N]
// Lee datos/importacion-goodreads/ y datos/fuentes/wikidata.json (si está). A Google solo se envían
// título, autor e ISBN. La clave va en una cabecera: no está en las direcciones, ni en la caché, ni
// en la salida. Las respuestas se guardan en datos/fuentes/cache-google/: al repetirlo sigue donde se
// quedó (la cuota por defecto son 1.000 consultas al día). Una consulta por segundo.
// Resultado libro a libro en datos/fuentes/google-books.json (fuera de git); aquí, solo totales.
// Para probarlo sin clave de verdad: GOOGLE_BOOKS_URL (otro servidor) y GOOGLE_BOOKS_PAUSA (ms).
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const ROOT = new URL('../../', import.meta.url)
const data = (path) => new URL(`datos/${path}`, ROOT)
const json = (path) => JSON.parse(readFileSync(data(path), 'utf8'))
const sha = (s) => createHash('sha1').update(s).digest('hex')

function fail(message) {
  console.error(message)
  process.exit(1)
}

const KEY = process.env.GOOGLE_BOOKS_KEY?.trim()
if (!KEY) fail('Falta la clave: define la variable de entorno GOOGLE_BOOKS_KEY (no se guarda en ningún archivo).')
// Una clave con espacios o saltos de línea haría fallar fetch con un error que la enseña.
if (!/^[\x21-\x7e]+$/.test(KEY)) fail('GOOGLE_BOOKS_KEY tiene caracteres que no puede llevar una clave.')

const BASE = process.env.GOOGLE_BOOKS_URL ?? 'https://www.googleapis.com/books/v1'
const local = ['localhost', '127.0.0.1'].includes(new URL(BASE).hostname)
if (!local && !BASE.startsWith('https://www.googleapis.com/')) fail('GOOGLE_BOOKS_URL solo vale para un servidor local de pruebas.')
const PAUSE = local ? Number(process.env.GOOGLE_BOOKS_PAUSA ?? 1000) : 1000

let limit = Infinity
const args = process.argv.slice(2)
if (args.length) {
  limit = args.length === 2 && args[0] === '--limite' ? Number(args[1]) : NaN
  if (!Number.isInteger(limit) || limit < 1) fail('Uso: node herramientas/fuentes/google-books.mjs [--limite N]')
}

// La caché de otro servidor (el de pruebas) no se mezcla con la de Google.
const CACHE = data(`fuentes/cache-google${local ? '-pruebas' : ''}/`)
mkdirSync(CACHE, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let sent = 0
let reused = 0

class Stop extends Error {}

/** Una búsqueda de volúmenes; las respuestas correctas quedan en la caché. */
async function volumes(params) {
  const url = `${BASE}/volumes?${new URLSearchParams(params)}`
  const file = new URL(`${sha(url)}.json`, CACHE)
  if (existsSync(file)) {
    reused++
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  for (let i = 0; i < 4; i++) {
    await sleep(PAUSE * (i + 1))
    sent++
    // El error de fetch no se muestra: solo que no responde.
    const res = await fetch(url, {
      headers: { 'X-Goog-Api-Key': KEY, 'User-Agent': 'Incipit/2.0 (investigacion de fuentes)' },
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null)
    if (res?.ok) {
      const body = await res.json().catch(() => null)
      if (!body) continue
      writeFileSync(file, JSON.stringify(body))
      return body
    }
    // Cuota o clave rechazada: insistir no arregla nada. Del cuerpo del error no se copia nada.
    if (res?.status === 429 || res?.status === 403) throw new Stop(`Google Books responde ${res.status} (cuota agotada o clave sin permiso).`)
    if (res && res.status < 500) throw new Stop(`Google Books responde ${res.status}: revisa la clave y que la «Books API» esté activada.`)
  }
  throw new Stop('Google Books no responde.')
}

const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** Sin la saga entre paréntesis, ni subtítulo, ni el título en otro idioma tras « / ». */
const clean = (title) => (title || '').replace(/\s*\([^)]*\)\s*$/, '').split(/ \/ |:/)[0].trim()
const surname = (author) => norm(author).split(' ').pop() ?? ''
const isSpanish = (v) => v.volumeInfo?.language === 'es'
const isbns = (v) => (v.volumeInfo?.industryIdentifiers ?? []).map((x) => x.identifier)

/** ¿Es el mismo libro? Título igual (o uno empieza por el otro, con palabra entera) y algún autor con ese apellido. */
function sameBook(v, titles, author) {
  const title = norm(clean(v.volumeInfo?.title))
  if (!title) return false
  const byAuthor = (v.volumeInfo?.authors ?? []).some((a) => norm(a).split(' ').includes(surname(author)))
  return byAuthor && titles.some((t) => title === t || title.startsWith(`${t} `) || t.startsWith(`${title} `))
}

/** Volúmenes en español de un libro: por el ISBN de su edición española y, después, por título y autor. */
async function search(book) {
  const found = new Map()
  let byIsbn = false
  if (book.isbn) {
    const body = await volumes({ q: `isbn:${book.isbn}`, maxResults: '5', printType: 'books' })
    // El ISBN ya dice que es ese libro, aunque Google no le ponga idioma.
    for (const v of body.items ?? []) if (isbns(v).includes(book.isbn)) found.set(v.id, v)
    byIsbn = found.size > 0
  }
  for (const title of book.titles) {
    const q = `intitle:"${title.replaceAll('"', '')}" inauthor:"${surname(book.author)}"`
    const body = await volumes({ q, langRestrict: 'es', maxResults: '40', printType: 'books' })
    const matches = (body.items ?? []).filter((v) => isSpanish(v) && sameBook(v, book.titles.map(norm), book.author))
    for (const v of matches) found.set(v.id, v)
    if (matches.length) break
  }
  return { byIsbn, volumes: [...found.values()] }
}

/** Lo que ya se sabe de Open Library (la caché del emparejador). */
function openLibraryWork(work) {
  for (const dir of ['cache', 'cache-v2']) {
    const file = data(`importacion-goodreads/${dir}/${sha(`https://openlibrary.org/works/${work}.json`)}.json`)
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  }
  return null
}
/** ¿Parece español? Cuenta palabras muy corrientes (basta para separar del inglés). */
function looksSpanish(text) {
  const words = norm(text).split(' ')
  const count = (list) => words.filter((w) => list.includes(w)).length
  return count(['el', 'la', 'los', 'las', 'que', 'una', 'por', 'con', 'del']) > count(['the', 'and', 'of', 'to', 'is', 'his', 'her', 'with'])
}

const INPUT = 'importacion-goodreads/resultado-3-app.json'
const REF = 'importacion-goodreads/resultado-2-con-deteccion-comics.json'
if (!existsSync(data(INPUT)) || !existsSync(data(REF))) fail(`Faltan datos/${INPUT} y datos/${REF} (ver herramientas/README.md).`)
const rows = json(INPUT)
const ref = json(REF)
const wikidata = new Map(existsSync(data('fuentes/wikidata.json')) ? json('fuentes/wikidata.json').map((b) => [b.obra, b.wikidata]) : [])

const books = rows
  .map((r, i) => {
    const spanish = r.idioma === 'spa' && !!r.edicion
    const wd = wikidata.get(r.obra)
    const description = openLibraryWork(r.obra)?.description
    // Páginas de la edición elegida: solo se conocen si es la misma que en la referencia (como en bne.mjs).
    const main = ref[i]?.principal
    return {
      comic: ref[i]?.comic,
      title: r.titulo,
      work: r.obra,
      author: ref[i]?.autor ?? '',
      // Los títulos en español que se conocen, antes que el de Goodreads.
      titles: [...new Set([spanish ? r.edicion.titulo : null, wd?.es, r.titulo].map(clean).filter((t) => norm(t)))],
      isbn: spanish ? r.edicion.isbn || null : null,
      ol: {
        spanish,
        cover: !!r.edicion?.portada,
        pages: !!(main && main.isbn === r.edicion?.isbn && main.paginas),
        spanishSynopsis: looksSpanish(typeof description === 'string' ? description : (description?.value ?? '')),
        wikipedia: !!wd?.wikipediaEs,
      },
    }
  })
  .filter((b) => !b.comic && b.author && b.titles.length)

const out = []
let stopped = null
for (const book of books.slice(0, limit)) {
  try {
    const { byIsbn, volumes: found } = await search(book)
    const info = found.map((v) => v.volumeInfo ?? {})
    out.push({
      titulo: book.title,
      obra: book.work,
      openLibrary: book.ol,
      google: {
        porIsbn: byIsbn,
        ediciones: info.length,
        portada: info.some((v) => v.imageLinks?.thumbnail || v.imageLinks?.smallThumbnail),
        paginas: info.find((v) => v.pageCount > 0)?.pageCount ?? null,
        sinopsis: info.find((v) => v.description && v.language === 'es')?.description ?? null,
      },
    })
  } catch (error) {
    if (!(error instanceof Stop)) throw error
    stopped = error.message
    break
  }
}

mkdirSync(data('fuentes/'), { recursive: true })
writeFileSync(data(`fuentes/google-books${local ? '-pruebas' : ''}.json`), JSON.stringify(out, null, 1))

const count = (ok) => out.filter(ok).length
console.log(
  JSON.stringify(
    {
      libros: books.length,
      medidos: out.length,
      consultas: { enviadas: sent, deLaCache: reused },
      encontradosEnEspanol: count((b) => b.google.ediciones),
      edicionesEspanolas: {
        sinEllaEnOpenLibrary: count((b) => !b.openLibrary.spanish),
        lasAportaGoogle: count((b) => !b.openLibrary.spanish && b.google.ediciones),
        isbnDeOpenLibraryEnGoogle: count((b) => b.google.porIsbn),
      },
      portadas: {
        sinEllaEnOpenLibrary: count((b) => !b.openLibrary.cover),
        lasAportaGoogle: count((b) => !b.openLibrary.cover && b.google.portada),
      },
      paginas: {
        sinDatoDeOpenLibrary: count((b) => !b.openLibrary.pages),
        lasAportaGoogle: count((b) => !b.openLibrary.pages && b.google.paginas),
      },
      sinopsisEnEspanol: {
        enGoogle: count((b) => b.google.sinopsis),
        sinEllaEnOpenLibrary: count((b) => !b.openLibrary.spanishSynopsis),
        lasAportaGoogle: count((b) => !b.openLibrary.spanishSynopsis && b.google.sinopsis),
        yNoEstanEnWikipedia: count((b) => !b.openLibrary.spanishSynopsis && !b.openLibrary.wikipedia && b.google.sinopsis),
      },
    },
    null,
    1,
  ),
)
if (stopped) {
  console.error(`${stopped}\nSe ha parado tras ${out.length} libros. Vuelve a ejecutarlo más tarde: sigue donde se quedó.`)
  process.exitCode = 2
}
