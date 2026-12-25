import { describe, expect, it } from 'vitest'
import { isBookEan, isbn10to13, isbn13to10, isEan13, parseIsbn } from './isbn'

describe('ISBN', () => {
  it('comprueba el dígito de control', () => {
    expect(isEan13('9788408163435')).toBe(true)
    expect(isEan13('9788408163436')).toBe(false)
    expect(isEan13('978840816343')).toBe(false)
  })

  it('solo 978 y 979 son libros; 979-0 es música impresa', () => {
    expect(isBookEan('9788408163435')).toBe(true)
    expect(isBookEan('9791387600006')).toBe(true)
    expect(isBookEan('9790000000001')).toBe(false)
    expect(isEan13('9790000000001')).toBe(true)
    // Otro producto (un EAN válido que no es un libro) y el complemento del precio.
    expect(isEan13('8412345678905')).toBe(true)
    expect(isBookEan('8412345678905')).toBe(false)
    expect(isBookEan('51995')).toBe(false)
  })

  it('pasa de 13 a 10 y al revés (con X); un 979 no tiene ISBN-10', () => {
    expect(isbn13to10('9780143034902')).toBe('0143034901')
    expect(isbn10to13('0143034901')).toBe('9780143034902')
    expect(isbn13to10('9788420471839')).toBe('8420471836')
    expect(isbn10to13('043942089X')).toBe('9780439420891')
    expect(isbn13to10('9780439420891')).toBe('043942089X')
    expect(isbn13to10('9791090636071')).toBeUndefined()
  })

  it('lee lo que se escribe, con guiones; lo mal escrito, no', () => {
    expect(parseIsbn('84-08-16343-5')).toBe(undefined)
    expect(parseIsbn('978-84-08-16343-5')).toBe('9788408163435')
    expect(parseIsbn('0-14-303490-1')).toBe('9780143034902')
    expect(parseIsbn('dune')).toBeUndefined()
  })
})
