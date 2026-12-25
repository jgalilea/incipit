import { describe, expect, it } from 'vitest'
import { rankEditions, scoreEdition } from '../catalog/edition'
import { editionLanguage, isbnRegion, isSpanishIsbn } from '../catalog/language'
import { COUNTRIES, isbnCountry, OTHER_SPANISH_PREFIXES } from './countries'

const isbn = (prefix: string) => `${prefix}${'0'.repeat(13 - prefix.length)}`
const edition = (n: number, prefix: string) => ({ key: `/books/OL${n}M`, title: 'Dune', isbn_13: [isbn(prefix)] })

describe('países de las ediciones', () => {
  it('cada prefijo es de su país, y España incluye el 979-13 pero no el 9798 (Estados Unidos)', () => {
    for (const c of COUNTRIES) for (const p of c.prefixes) expect(isbnCountry(isbn(p)), p).toBe(c.id)
    expect(isSpanishIsbn(isbn('97913'))).toBe(true)
    expect(isbnRegion(isbn('97913'))).toBe('es-ES')
    expect(isSpanishIsbn(isbn('9798'))).toBe(false)
    expect(isbnRegion(isbn('9798'))).toBe('en')
    expect(isbnCountry('8466353771')).toBe('ES')
    expect(isbnCountry(undefined)).toBeUndefined()
  })

  it('los demás países de habla hispana también son en español', () => {
    for (const p of [...OTHER_SPANISH_PREFIXES, ...COUNTRIES.flatMap((c) => c.prefixes)]) {
      expect(editionLanguage(edition(1, p)), p).toBe('spa')
    }
  })

  it('con cada país, gana su edición; con España, la de siempre', () => {
    const all = COUNTRIES.map((c, i) => edition(i, c.prefixes.at(-1)!))
    for (const [i, c] of COUNTRIES.entries()) {
      expect(rankEditions(all, 'spa', c.id)[0]!.edition.key, c.id).toBe(all[i]!.key)
      expect(scoreEdition(all[i]!, null, c.id).flags).not.toContain(c.id === 'ES' ? 'fuera de España' : 'de otro país')
    }
    expect(rankEditions(all)[0]!.edition.key).toBe(all[0]!.key)
    expect(scoreEdition(all[1]!, null, 'AR').flags).toContain('de otro país')
  })
})
