import { describe, expect, it } from 'vitest'
import { base32, isCode, isKey, newCode, newKey, normalize } from './key'

describe('claves en base32 de Crockford', () => {
  it('codifica como el estándar (sin I, L, O ni U)', () => {
    expect(base32(new Uint8Array([0, 0, 0, 0, 0]))).toBe('00000000')
    expect(base32(new Uint8Array([255, 255, 255, 255, 255]))).toBe('ZZZZZZZZ')
    expect(base32(new TextEncoder().encode('f'))).toBe('CR')
  })

  it('la clave tiene 26 caracteres en grupos de 4', () => {
    const k = newKey()
    expect(k).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/)
    expect(isKey(normalize(k))).toBe(true)
    expect(newKey()).not.toBe(k)
  })

  it('el código de vinculación tiene 8 caracteres', () => {
    const c = newCode()
    expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(isCode(normalize(c))).toBe(true)
  })

  it('perdona minúsculas, espacios y letras que se confunden', () => {
    expect(normalize(' k7qf 2m9x-hboi ')).toBe('K7QF2M9XHB01')
    expect(normalize('7k2m-q9xl')).toBe('7K2MQ9X1')
    expect(isKey(normalize('abc'))).toBe(false)
    expect(isCode(normalize('7K2M-Q9XU'))).toBe(false)
  })
})
