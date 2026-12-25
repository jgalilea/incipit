import { describe, expect, it } from 'vitest'
import { href, parse } from './router'

describe('rutas', () => {
  it('ida y vuelta', () => {
    expect(parse('/libro/abc')).toEqual({ name: 'book', id: 'abc' })
    expect(parse('/buscar', '?q=El%20archivo')).toEqual({ name: 'search', q: 'El archivo' })
    expect(href({ name: 'search', q: 'Ñandú & co' })).toBe('/buscar?q=%C3%91and%C3%BA%20%26%20co')
    // El tema que se explora va en la dirección; con algo escrito, manda lo escrito.
    expect(parse('/nuevo', '?isbn=9788408163435')).toEqual({ name: 'manual', isbn: '9788408163435' })
    expect(parse('/nuevo', '?isbn=hola')).toEqual({ name: 'manual' })
    expect(href({ name: 'manual', isbn: '9788408163435' })).toBe('/nuevo?isbn=9788408163435')
    expect(parse('/buscar', '?tema=scifi')).toEqual({ name: 'search', q: undefined, theme: 'scifi' })
    expect(href({ name: 'search', theme: 'scifi' })).toBe('/buscar?tema=scifi')
    expect(href({ name: 'search', q: 'x', theme: 'scifi' })).toBe('/buscar?q=x')
  })
  it('sincronizar, vincular y privacidad', () => {
    expect(parse('/ajustes/sincronizar')).toEqual({ name: 'sync' })
    expect(parse('/vincular')).toEqual({ name: 'sync', link: true })
    expect(parse('/privacidad')).toEqual({ name: 'privacy' })
    expect(href({ name: 'sync' })).toBe('/ajustes/sincronizar')
    expect(href({ name: 'privacy' })).toBe('/privacidad')
  })
  it('una dirección mal codificada no rompe la app', () => {
    expect(() => parse('/libro/%E0')).not.toThrow()
    expect(parse('/libro/%E0')).toEqual({ name: 'book', id: '%E0' })
  })
})
