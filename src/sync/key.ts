/**
 * Claves y códigos en base32 de Crockford (sin I, L, O ni U, para que no se
 * confundan al escribirlos). Lo usan el Worker (al crearlos) y la app (al
 * leer lo que escribe el usuario).
 *
 * - Clave de la cuenta: 128 bits → 26 caracteres, en grupos de 4.
 * - Código de vinculación: 40 bits → 8 caracteres, en dos grupos de 4.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export const KEY_LENGTH = 26
export const CODE_LENGTH = 8

/** Codifica bytes en base32 de Crockford (sin relleno). */
export function base32(bytes: Uint8Array): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const b of bytes) {
    buffer = (buffer << 8) | b
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31]
      bits -= 5
    }
    buffer &= (1 << bits) - 1
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31]
  return out
}

/** Agrupa de 4 en 4 con guiones: `K7QF-2M9X-…`. */
export function group(s: string): string {
  return s.match(/.{1,4}/g)?.join('-') ?? ''
}

/**
 * Limpia lo que escribe el usuario: mayúsculas, sin espacios ni guiones, y las
 * letras que se confunden pasan a su cifra (O → 0, I y L → 1). La U no existe.
 */
export function normalize(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\-_.·]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
}

/** ¿Es una clave de cuenta bien formada? (Después de `normalize`.) */
export function isKey(s: string): boolean {
  return s.length === KEY_LENGTH && [...s].every((c) => ALPHABET.includes(c))
}

/** ¿Es un código de vinculación bien formado? (Después de `normalize`.) */
export function isCode(s: string): boolean {
  return s.length === CODE_LENGTH && [...s].every((c) => ALPHABET.includes(c))
}

/** Clave nueva de 128 bits. */
export function newKey(): string {
  return group(base32(crypto.getRandomValues(new Uint8Array(16))))
}

/** Código de vinculación nuevo de 40 bits. */
export function newCode(): string {
  return group(base32(crypto.getRandomValues(new Uint8Array(5))))
}
