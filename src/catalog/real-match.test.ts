/**
 * El emparejador con la biblioteca real (datos/, fuera de git), comparado con
 * el resultado del prototipo. Es lento y usa la red, así que solo se ejecuta
 * a propósito:
 *
 *   REAL_MATCH=1 npx vitest run src/catalog/real-match.test.ts
 *
 * Reutiliza la caché del prototipo (mismas URLs) y guarda lo nuevo en
 * datos/importacion-goodreads/cache-v2. A Open Library solo van título,
 * autor e ISBN. Solo muestra totales; el detalle libro a libro se escribe en
 * datos/importacion-goodreads/resultado-3-app.json.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'

vi.mock('./covers', () => ({ checkCover: async () => true, coverUrl: () => '' }))

const DATA = new URL('../../datos/', import.meta.url)
const CSV = new URL('goodreads_library_export.csv', DATA)
const REF = new URL('importacion-goodreads/resultado-2-con-deteccion-comics.json', DATA)
const OLD_CACHE = new URL('importacion-goodreads/cache/', DATA)
const NEW_CACHE = new URL('importacion-goodreads/cache-v2/', DATA)
const OUT = new URL('importacion-goodreads/resultado-3-app.json', DATA)

const enabled = process.env.REAL_MATCH === '1' && existsSync(CSV) && existsSync(REF)

function installFetch() {
  mkdirSync(NEW_CACHE, { recursive: true })
  const real = globalThis.fetch
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    const key = `${createHash('sha1').update(url).digest('hex')}.json`
    for (const dir of [OLD_CACHE, NEW_CACHE]) {
      const f = new URL(key, dir)
      if (existsSync(f)) {
        const body = readFileSync(f, 'utf8')
        return new Response(body === 'null' ? '{}' : body, {
          status: body === 'null' ? 404 : 200,
          headers: { 'content-type': 'application/json' },
        })
      }
    }
    const res = await real(url, { headers: { Accept: 'application/json', 'User-Agent': 'Incipit/2.0 (pruebas)' } })
    if (res.status === 404) writeFileSync(new URL(key, NEW_CACHE), 'null')
    else if (res.ok) {
      const text = await res.text()
      writeFileSync(new URL(key, NEW_CACHE), text)
      return new Response(text, { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return res
  }) as typeof fetch
}

interface Ref {
  titulo: string
  comic?: boolean
  obra?: { key: string }
  principal?: { isbn?: string; editorial?: string; portada?: number | null }
  resultado: string
}

describe.skipIf(!enabled)('emparejador con la biblioteca real', () => {
  it('compara con el prototipo', { timeout: 60 * 60_000 }, async () => {
    installFetch()
    const { parseGoodreadsCsv, isComic } = await import('../import/goodreads')
    const { matchBook } = await import('./match')
    const { editionLanguage } = await import('./language')
    const rows = parseGoodreadsCsv(readFileSync(CSV, 'utf8'))
    const ref = JSON.parse(readFileSync(REF, 'utf8')) as Ref[]

    const results: Record<string, unknown>[] = new Array(rows.length)
    let next = 0
    const worker = async () => {
      for (let i = next++; i < rows.length; i = next++) {
        const r = rows[i]!
        try {
          const m = await matchBook({
            title: r.title,
            author: r.authors[0] ?? '',
            isbn: r.isbn,
            originalYear: r.originalYear,
            seriesIndex: r.seriesIndex,
          })
          results[i] = m.found
            ? {
                titulo: r.rawTitle,
                obra: m.workId,
                via: m.via,
                confianza: m.confidence,
                idioma: m.main ? editionLanguage(m.main.edition) : null,
                original: m.fellBackToOriginal,
                edicion: m.main && {
                  titulo: m.main.edition.title,
                  editorial: m.main.edition.publishers?.[0],
                  isbn: m.main.edition.isbn_13?.[0] ?? m.main.edition.isbn_10?.[0],
                  portada: m.main.edition.covers?.[0] ?? null,
                  avisos: m.main.flags,
                },
              }
            : { titulo: r.rawTitle, obra: null }
        } catch (e) {
          results[i] = { titulo: r.rawTitle, error: String(e) }
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker))
    writeFileSync(OUT, JSON.stringify(results, null, 1))

    const books = rows
      .map((r, i) => ({ r, ref: ref[i]!, res: results[i] as Record<string, any> }))
      .filter((x) => !isComic(x.r.comicHints) && !x.ref.comic)
    const spa = books.filter((x) => x.res.idioma === 'spa')
    const refSpa = books.filter((x) => x.ref.principal)
    const sameWork = books.filter((x) => x.ref.obra && x.res.obra && `/works/${x.res.obra}` === x.ref.obra.key).length
    const catalanBefore = books.filter((x) => /columna|labutxaca|edicions 62|empúries|proa/i.test(x.ref.principal?.editorial ?? '')).length
    const catalanNow = books.filter((x) => /columna|labutxaca|edicions 62|empúries|proa/i.test(x.res.edicion?.editorial ?? '')).length
    const selfPubBefore = books.filter((x) => /createspace|independently/i.test(x.ref.principal?.editorial ?? '')).length
    const selfPubNow = books.filter((x) => /createspace|independently/i.test(x.res.edicion?.editorial ?? '')).length
    const confidence: Record<string, number> = {}
    for (const x of books) confidence[x.res.confianza ?? 'sin encontrar'] = (confidence[x.res.confianza ?? 'sin encontrar'] ?? 0) + 1
    const summary = {
      libros: books.length,
      mismaObraQueElPrototipo: sameWork,
      conEdicionEspanola: { app: spa.length, prototipo: refSpa.length },
      conPortada: {
        app: spa.filter((x) => x.res.edicion?.portada).length,
        prototipo: refSpa.filter((x) => x.ref.principal?.portada).length,
      },
      deEspana: {
        app: spa.filter((x) => /^97884|^84/.test(x.res.edicion?.isbn ?? '')).length,
        prototipo: refSpa.filter((x) => /^97884|^84/.test(x.ref.principal?.isbn ?? '')).length,
      },
      enCatalan: { app: catalanNow, prototipo: catalanBefore },
      autoediciones: { app: selfPubNow, prototipo: selfPubBefore },
      enIdiomaOriginal: books.filter((x) => x.res.original).length,
      sinEncontrar: books.filter((x) => !x.res.obra).length,
      errores: books.filter((x) => x.res.error).length,
      confianza: confidence,
    }
    console.log(JSON.stringify(summary, null, 1))
    expect(summary.errores).toBe(0)
  })
})
