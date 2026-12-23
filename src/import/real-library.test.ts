/**
 * Prueba con la biblioteca real del usuario (datos/, fuera de git). Si no
 * está, se salta. Solo muestra totales: nunca títulos ni listados.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isComic, parseGoodreadsCsv } from './goodreads'

const CSV = new URL('../../datos/goodreads_library_export.csv', import.meta.url)
const REF = new URL('../../datos/importacion-goodreads/resultado-2-con-deteccion-comics.json', import.meta.url)
const available = existsSync(CSV) && existsSync(REF)

describe.skipIf(!available)('biblioteca real de Goodreads (datos/)', () => {
  it('analiza el CSV y detecta cómics y manga con dos indicios', () => {
    const rows = parseGoodreadsCsv(readFileSync(CSV, 'utf8'))
    const ref = JSON.parse(readFileSync(REF, 'utf8')) as { titulo: string; comic: boolean }[]
    expect(rows.length).toBe(ref.length)

    const status = { reading: 0, toRead: 0, read: 0, abandoned: 0 }
    for (const r of rows) status[r.status]++
    const comics = rows.map((r) => isComic(r.comicHints))
    const refComics = ref.map((r) => r.comic)
    let both = 0
    let onlyNew = 0
    let onlyRef = 0
    for (let i = 0; i < rows.length; i++) {
      if (comics[i] && refComics[i]) both++
      else if (comics[i]) onlyNew++
      else if (refComics[i]) onlyRef++
    }
    const hintCount: Record<string, number> = {}
    for (const r of rows) for (const h of r.comicHints) hintCount[h] = (hintCount[h] ?? 0) + 1
    console.log(
      JSON.stringify(
        {
          filas: rows.length,
          estados: status,
          conIsbn: rows.filter((r) => r.isbn).length,
          conNota: rows.filter((r) => r.rating).length,
          leidosConFecha: rows.filter((r) => r.status === 'read' && r.dateRead).length,
          relecturas: rows.filter((r) => r.readCount > 1).length,
          comics: {
            nuevo: comics.filter(Boolean).length,
            prototipo: refComics.filter(Boolean).length,
            ambos: both,
            soloNuevo: onlyNew,
            soloPrototipo: onlyRef,
          },
          indicios: hintCount,
        },
        null,
        1,
      ),
    )
    expect(rows.every((r) => r.title && r.authors.length)).toBe(true)
  })
})
