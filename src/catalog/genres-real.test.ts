/**
 * Cobertura de las reglas de género con la biblioteca real (datos/, fuera de git): lo que dan las
 * tres fuentes, guardado de antemano. No usa la red:
 *
 *   REAL_GENRES=1 npx vitest run src/catalog/genres-real.test.ts
 *
 * Solo muestra totales.
 */
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { genresFromSources } from './genreRules'

const FILE = new URL('../../datos/fuentes/generos.json', import.meta.url)

interface Collected {
  ol: string[]
  p136: string[]
  bne: { '655': string[]; '653': string[] } | null
}

describe.skipIf(process.env.REAL_GENRES !== '1' || !existsSync(FILE))('géneros con la biblioteca real', () => {
  it('al menos el 85 % de los libros recibe alguno', () => {
    const books = JSON.parse(readFileSync(FILE, 'utf8')) as Collected[]
    const found = books.filter(
      (b) => genresFromSources({ wikidata: b.p136, bne: b.bne ? [...b.bne['655'], ...b.bne['653']] : [], openLibrary: b.ol }).length,
    ).length
    console.log(`Con género: ${found} de ${books.length} (${((100 * found) / books.length).toFixed(1)} %)`)
    expect(found / books.length).toBeGreaterThanOrEqual(0.85)
  })
})
