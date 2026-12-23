import { describe, expect, it } from 'vitest'
import { href, parse } from './router'

describe('rutas', () => {
  it('ida y vuelta', () => {
    expect(parse('/libro/abc')).toEqual({ name: 'book', id: 'abc' })
    expect(parse('/buscar', '?q=El%20archivo')).toEqual({ name: 'search', q: 'El archivo' })
    expect(href({ name: 'search', q: 'Ñandú & co' })).toBe('/buscar?q=%C3%91and%C3%BA%20%26%20co')
  })
  it('una dirección mal codificada no rompe la app', () => {
    expect(() => parse('/libro/%E0')).not.toThrow()
    expect(parse('/libro/%E0')).toEqual({ name: 'book', id: '%E0' })
  })
})
