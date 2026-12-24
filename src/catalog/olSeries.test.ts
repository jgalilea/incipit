import { describe, expect, it } from 'vitest'
import type { OLEdition } from './openLibrary'
import { parseSeries, sameSeries, seriesFromEditions } from './olSeries'

const ed = (key: string, ...series: string[]): OLEdition => ({ key: `/books/${key}`, series })

describe('leer la saga de una edición', () => {
  it('nombre y número, con las formas que se ven en Open Library', () => {
    expect(parseSeries('Tales of the Otori, #1')).toEqual({ name: 'Tales of the Otori', index: '1' })
    expect(parseSeries('Twilight -- bk. 2')).toEqual({ name: 'Twilight', index: '2' })
    expect(parseSeries('Empire of the Vampire #1')).toEqual({ name: 'Empire of the Vampire', index: '1' })
    expect(parseSeries('James Bond (vol. 3)')).toEqual({ name: 'James Bond', index: '3' })
    expect(parseSeries('Crónicas de la Torre ; 2')).toEqual({ name: 'Crónicas de la Torre', index: '2' })
    expect(parseSeries('Mundodisco 1,5')).toEqual({ name: 'Mundodisco', index: '1.5' })
  })

  it('colecciones de editorial, sin número o con número de colección: no valen', () => {
    expect(parseSeries('Booket')).toBeNull()
    expect(parseSeries('Biblioteca de autor ; 12')).toBeNull()
    expect(parseSeries('Booket -- 2045')).toBeNull()
    expect(parseSeries('Jet de Plaza & Janés -- vol. 202/')).toBeNull()
    expect(parseSeries('The novels of Fyodor Dostoevsky #4')).toBeNull()
    expect(parseSeries('Ave fénix ; 10')).toBeNull()
  })

  it('con varios números no se sabe cuál es el tomo: no vale', () => {
    expect(parseSeries('The Mistborn Saga (#7), Mistborn, Era 2: Wax & Wayne (#4), The Cosmere #16')).toBeNull()
  })
})

describe('la saga de una obra, por sus ediciones', () => {
  it('vale la que repiten al menos dos ediciones con el mismo número', () => {
    expect(seriesFromEditions([ed('1', 'Tales of the Otori, #1'), ed('2', 'Tales of the Otori #1'), ed('3', 'Booket')])).toEqual({
      name: 'Tales of the Otori',
      index: '1',
    })
  })

  it('una sola edición no basta (así no cuelan las colecciones: «Ave fénix», «Présence du futur»)', () => {
    expect(seriesFromEditions([ed('1', 'Présence du futur #8'), ed('2')])).toBeNull()
  })

  it('dos números distintos no se suman, y gana la que más ediciones repiten', () => {
    expect(seriesFromEditions([ed('1', 'Saga X #1'), ed('2', 'Saga X #2')])).toBeNull()
    expect(seriesFromEditions([ed('1', 'Saga X #2'), ed('2', 'Saga X #2'), ed('3', 'Saga X #2'), ed('4', 'Otra #5'), ed('5', 'Otra #5')])).toEqual({
      name: 'Saga X',
      index: '2',
    })
  })

  it('con o sin «The» delante es la misma', () => {
    expect(seriesFromEditions([ed('1', 'The Earthsea Cycle, #1'), ed('2', 'Earthsea Cycle #1')])).toMatchObject({ index: '1' })
  })

  it('la misma edición repetida cuenta una vez, y sin ediciones no hay saga', () => {
    expect(seriesFromEditions([ed('1', 'Saga X #1', 'Saga X, #1')])).toBeNull()
    expect(seriesFromEditions([])).toBeNull()
  })
})

describe('reconocer la misma saga con otro nombre', () => {
  it('por cualquiera de las etiquetas de Wikidata, sin «The» ni mayúsculas', () => {
    expect(sameSeries('Tales of the Otori', ['Leyendas de los Otori', 'Tales of the Otori'])).toBe(true)
    expect(sameSeries('The James Bond', ['James Bond'])).toBe(true)
    expect(sameSeries('The Mistborn Saga', ['Cosmere'])).toBe(false)
    expect(sameSeries('Saga', [])).toBe(false)
  })
})
