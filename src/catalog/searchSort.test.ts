import { describe, expect, it } from 'vitest'
import type { SearchHit } from './search'
import { isSeriesQuery, seriesOfHits, sortHits } from './searchSort'
import type { WikidataSeries } from './wikidata'

const hit = (workId: string, title: string, year?: number, author = 'Brandon Sanderson'): SearchHit => ({
  workId,
  title,
  authors: [author],
  year,
  editions: 1,
})
const saga = (name: string, index?: string): WikidataSeries => ({ item: `Q${name}`, name, spanish: true, index })

const hits = [
  hit('W3', 'Juramentada', 2017),
  hit('W9', 'Juramentada', 2023),
  hit('W1', 'El camino de los reyes', 2010),
  hit('W2', 'Palabras radiantes', 2014),
  hit('W5', 'Elantris', 2005),
]
const found = {
  W1: saga('El archivo de las tormentas', '1'),
  W2: saga('El archivo de las tormentas', '2'),
  W3: saga('El archivo de las tormentas', '3'),
}

describe('orden de Buscar', () => {
  it('la obra repetida en Open Library hereda la saga de su gemela', () => {
    expect(seriesOfHits(hits, found).W9).toEqual(found.W3)
    expect(seriesOfHits(hits, found).W5).toBeUndefined()
  })

  it('relevancia, año, A–Z y saga', () => {
    const s = seriesOfHits(hits, found)
    expect(sortHits(hits, 'relevance', s).map((h) => h.workId)).toEqual(['W3', 'W9', 'W1', 'W2', 'W5'])
    expect(sortHits(hits, 'year', s).map((h) => h.workId)).toEqual(['W5', 'W1', 'W2', 'W3', 'W9'])
    expect(sortHits(hits, 'title', s).map((h) => h.workId)).toEqual(['W1', 'W5', 'W3', 'W9', 'W2'])
    // Por tomo; los sin saga, al final.
    expect(sortHits(hits, 'series', s).map((h) => h.workId)).toEqual(['W1', 'W2', 'W3', 'W9', 'W5'])
    // A–Z con el título que se ve (el de la edición en español).
    expect(sortHits(hits, 'title', s, { W5: 'Zzz' }).at(-1)!.workId).toBe('W5')
  })

  it('invertido: al revés, pero lo que no tiene el dato sigue al final', () => {
    const s = seriesOfHits(hits, found)
    expect(sortHits(hits, 'year', s, {}, true).map((h) => h.workId)).toEqual(['W9', 'W3', 'W2', 'W1', 'W5'])
    expect(sortHits(hits, 'series', s, {}, true).map((h) => h.workId)).toEqual(['W3', 'W9', 'W2', 'W1', 'W5'])
    expect(sortHits([...hits, hit('W0', 'Sin año')], 'year', s, {}, true).at(-1)!.workId).toBe('W0')
    expect(sortHits(hits, 'title', s, {}, true).map((h) => h.workId)).toEqual(['W2', 'W3', 'W9', 'W5', 'W1'])
  })

  it('buscar el nombre de una saga la ordena por tomo; un título suelto, no', () => {
    const s = seriesOfHits(hits, found)
    expect(isSeriesQuery('el archivo de las tormentas', hits, s)).toBe(true)
    expect(isSeriesQuery('Archivo de las Tormentas', hits, s)).toBe(true)
    expect(isSeriesQuery('elantris', hits, s)).toBe(false)
    expect(isSeriesQuery('el', hits, s)).toBe(false)
  })
})
