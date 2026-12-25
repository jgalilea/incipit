/**
 * El código de barras de un libro (fase 4): un EAN-13 que empieza por 978 o 979, que es su ISBN-13.
 * Módulo puro.
 */

/** ¿Trece cifras con el dígito de control correcto? */
export function isEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false
  const sum = [...code].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0)
  return sum % 10 === 0
}

/**
 * ¿Es el ISBN de un libro? 978 o 979, salvo 979-0, que es música impresa (ISMN). El complemento de
 * cinco cifras del precio y los demás códigos de la contraportada no lo son.
 */
export const isBookEan = (code: string): boolean => isEan13(code) && /^97[89]/.test(code) && !code.startsWith('9790')

/** ISBN-10 de un ISBN-13; solo los 978 lo tienen. */
export function isbn13to10(isbn: string): string | undefined {
  if (!isEan13(isbn) || !isbn.startsWith('978')) return undefined
  const body = isbn.slice(3, 12)
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (10 - i), 0)
  const check = (11 - (sum % 11)) % 11
  return body + (check === 10 ? 'X' : String(check))
}

export function isbn10to13(isbn: string): string {
  const body = `978${isbn.slice(0, 9)}`
  const sum = [...body].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0)
  return body + String((10 - (sum % 10)) % 10)
}

/**
 * El ISBN-13 de un texto escrito (con guiones o espacios, en 10 o en 13 cifras), o undefined si no
 * es un ISBN de libro bien escrito.
 */
export function parseIsbn(text: string): string | undefined {
  const t = text.replace(/[-\s]/g, '').toUpperCase()
  if (/^\d{9}[\dX]$/.test(t)) {
    const full = isbn10to13(t)
    return isbn13to10(full) === t ? full : undefined
  }
  return isBookEan(t) ? t : undefined
}
