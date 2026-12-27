import { describe, expect, it, vi } from 'vitest'
import {
  mostCommonTitle,
  originalLanguage,
  pickMainEdition,
  publisherKey,
  rankEditions,
  scoreEdition,
  toEdition,
  writtenLanguage,
} from './edition'
import type { OLEdition } from './openLibrary'

let n = 0
/** Edición española de España «completa»: ISBN 978-84, portada, páginas y papel. */
const ed = (over: Partial<OLEdition> = {}): OLEdition => ({
  key: `/books/OL${++n}M`,
  title: 'El imperio final',
  publishers: ['Nova'],
  publish_date: '2016',
  isbn_13: ['9788466658898'],
  number_of_pages: 672,
  covers: [100 + n],
  physical_format: 'Tapa blanda',
  ...over,
})
const lang = (code: string) => [{ key: `/languages/${code}` }]

describe('puntuación de una edición', () => {
  it('la edición normal de España, con portada, ISBN-13 y páginas, no tiene penalizaciones', () => {
    const s = scoreEdition(ed(), 'El imperio final')
    expect(s.flags).toEqual([])
    // 3 (España) + 3 (portada) + 2 (ISBN-13) + 1 (páginas) + 1 (papel) + 2 (título canónico) + 1 (reciente)
    expect(s.score).toBe(13)
  })

  it('marca lo que penaliza: fuera de España, sin portada, digital, especial y autoedición', () => {
    const s = scoreEdition(
      ed({
        isbn_13: ['9781512345678'],
        covers: [],
        physical_format: 'Audio CD',
        title: 'El imperio final (edición ilustrada)',
        publishers: ['CreateSpace Independent Publishing Platform'],
      }),
      null,
    )
    expect(s.flags).toEqual(['fuera de España', 'sin portada', 'digital', 'especial', 'autoedición'])
  })

  it('un ISBN-10 que empieza por 84 cuenta como de España', () => {
    const s = scoreEdition(ed({ isbn_13: undefined, isbn_10: ['8466658890'] }), null)
    expect(s.flags).not.toContain('fuera de España')
  })

  it('«Independently published» también es autoedición, y los ebooks son digitales', () => {
    expect(scoreEdition(ed({ publishers: ['Independently published'] }), null).flags).toContain('autoedición')
    expect(scoreEdition(ed({ physical_format: 'Kindle Edition' }), null).flags).toContain('digital')
    expect(scoreEdition(ed({ physical_format: 'ebook' }), null).flags).toContain('digital')
  })

  it('los estuches, packs y trilogías completas son ediciones especiales', () => {
    for (const title of ['Estuche Nacidos de la bruma', 'Pack El imperio final', 'Trilogía completa', 'Tomos 1 a 3']) {
      expect(scoreEdition(ed({ title }), null).flags, title).toContain('especial')
    }
  })
})

describe('título más repetido', () => {
  it('cuenta los títulos limpios y devuelve el más frecuente', () => {
    const eds = [
      ed({ title: 'El imperio final (Spanish Edition)' }),
      ed({ title: 'El imperio final' }),
      ed({ title: 'Nacidos de la bruma' }),
    ]
    expect(mostCommonTitle(eds)).toBe('El imperio final')
  })

  it('sin títulos, null', () => {
    expect(mostCommonTitle([])).toBeNull()
    expect(mostCommonTitle([ed({ title: '' })])).toBeNull()
  })
})

describe('orden de las ediciones', () => {
  it('solo entran las del idioma pedido (español por defecto)', () => {
    const es = ed()
    const en = ed({ title: 'The Final Empire', isbn_13: ['9780765311788'] })
    const ranked = rankEditions([en, es])
    expect(ranked.map((c) => c.edition)).toEqual([es])
    expect(ranked[0]!.language).toBe('spa')
    expect(rankEditions([en, es], 'eng').map((c) => c.edition)).toEqual([en])
  })

  it('prefiere la edición de España a la de América', () => {
    const america = ed({ isbn_13: ['9789875669123'], publishers: ['Ediciones B Argentina'] })
    const espana = ed()
    expect(rankEditions([america, espana])[0]!.edition).toBe(espana)
  })

  it('las ediciones en catalán con ISBN 978-84 no pasan por españolas', () => {
    const catalan = ed({ title: "L'imperi final", publishers: ['Columna'] })
    const espana = ed()
    expect(rankEditions([catalan, espana]).map((c) => c.edition)).toEqual([espana])
    expect(rankEditions([catalan, espana], 'cat').map((c) => c.edition)).toEqual([catalan])
  })

  it('la autoedición de CreateSpace y el audiolibro quedan por detrás de la edición normal', () => {
    const createSpace = ed({ publishers: ['CreateSpace'], languages: lang('spa') })
    const audio = ed({ physical_format: 'Audio CD' })
    const normal = ed({ publish_date: '2008' })
    const ranked = rankEditions([createSpace, audio, normal])
    expect(ranked[0]!.edition).toBe(normal)
    expect(ranked.find((c) => c.edition === createSpace)!.flags).toContain('autoedición')
    expect(ranked.find((c) => c.edition === audio)!.flags).toContain('digital')
  })

  it('con portada gana a sin portada', () => {
    const sin = ed({ covers: undefined })
    const con = ed({ publish_date: '2005' })
    expect(rankEditions([sin, con])[0]!.edition).toBe(con)
  })

  it('a igualdad de puntos, la más reciente', () => {
    // Las dos antes de 2010 para que el año no sume puntos.
    const vieja = ed({ publish_date: '2001' })
    const nueva = ed({ publish_date: '2007' })
    const ranked = rankEditions([vieja, nueva])
    expect(ranked[0]!.score).toBe(ranked[1]!.score)
    expect(ranked[0]!.edition).toBe(nueva)
  })
})

describe('edición principal', () => {
  it('si la portada de la mejor no vale, pierde los puntos de portada y gana la siguiente', async () => {
    const mala = ed({ covers: [1] })
    const buena = ed({ covers: [2], number_of_pages: undefined })
    const tercera = ed({ covers: [3], number_of_pages: undefined, publish_date: '2003' })
    const checkCover = vi.fn(async (id: number) => id !== 1)
    const main = await pickMainEdition([mala, buena, tercera], 'spa', checkCover)
    expect(main!.edition).toBe(buena)
    // En cuanto la primera tiene portada válida, no se miran más.
    expect(checkCover.mock.calls.map((c) => c[0])).toEqual([1, 2])
  })

  it('la candidata con portada mala queda marcada y sin portada', async () => {
    const mala = ed({ covers: [1] })
    const main = await pickMainEdition([mala], 'spa', async () => false)
    expect(main!.flags).toContain('portada no válida')
    expect(main!.edition.covers).toEqual([])
    // La edición original no se toca.
    expect(mala.covers).toEqual([1])
  })

  it('si la primera tiene portada válida, como mucho se comprueba además la segunda (van por parejas)', async () => {
    const checkCover = vi.fn(async () => true)
    const best = ed()
    const main = await pickMainEdition([ed({ number_of_pages: undefined }), ed({ number_of_pages: undefined }), best], 'spa', checkCover)
    expect(main!.edition).toBe(best)
    expect(checkCover).toHaveBeenCalledTimes(2)
  })

  it('las candidatas se comprueban de dos en dos: la segunda sale sin esperar a la primera', async () => {
    const asked: number[] = []
    const answer: (() => void)[] = []
    const checkCover = (id: number) => new Promise<boolean>((resolve) => (asked.push(id), answer.push(() => resolve(false))))
    const main = pickMainEdition([ed({ covers: [1] }), ed({ covers: [2] }), ed({ covers: [3] })], 'spa', checkCover)
    await Promise.resolve()
    expect(asked).toEqual([1, 2])
    answer.forEach((a) => a())
    await vi.waitFor(() => expect(asked).toEqual([1, 2, 3]))
    answer[2]!()
    expect((await main)!.flags).toContain('portada no válida')
  })

  it('gana la misma edición que comprobando de una en una, con cualquier mezcla de portadas malas', async () => {
    // El algoritmo de antes, tal cual (en serie).
    const sequential = async (editions: OLEdition[], check: (id: number) => Promise<boolean>) => {
      const ranked = rankEditions(editions, 'spa')
      for (let i = 0; i < Math.min(ranked.length, 6); i++) {
        const c = ranked[i]!
        const id = c.edition.covers?.[0]
        if (id && id > 0 && !(await check(id))) {
          c.score -= 3
          c.flags.push('portada no válida')
          c.edition = { ...c.edition, covers: [] }
        }
        const best = [...ranked].sort((a, b) => b.score - a.score)[0]!
        if (best === c && (c.edition.covers?.[0] ?? 0) > 0) break
      }
      return ranked.sort((a, b) => b.score - a.score)[0]
    }
    // Azar con semilla, para que un fallo se pueda repetir.
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    let severalInvalid = 0
    for (let round = 0; round < 3000; round++) {
      const editions = Array.from({ length: random(10) }, () =>
        ed({
          covers: [[], [-1], [1 + random(12)], [1 + random(12)], [1 + random(12)]][random(5)],
          number_of_pages: random(2) ? 300 : undefined,
          publish_date: String(1990 + random(30)),
          isbn_13: [random(2) ? '9788466658898' : '9780765311788'],
          physical_format: random(4) ? 'Tapa blanda' : 'ebook',
          languages: lang('spa'),
        }),
      )
      const bad = new Set(Array.from({ length: 12 }, (_, i) => i + 1).filter(() => random(3) < 2))
      const before: number[] = []
      const after: number[] = []
      const old = await sequential(editions, async (id) => (before.push(id), !bad.has(id)))
      const now = await pickMainEdition(editions, 'spa', async (id) => (after.push(id), !bad.has(id)))
      expect(now, `vuelta ${round}`).toEqual(old)
      const needed = new Set(before)
      // Las mismas, y como mucho una de más.
      for (const id of needed) expect(after, `vuelta ${round}`).toContain(id)
      expect(after.length, `vuelta ${round}`).toBeLessThanOrEqual(needed.size + 1)
      if ([...needed].filter((id) => bad.has(id)).length > 1) severalInvalid++
    }
    expect(severalInvalid).toBeGreaterThan(200)
  })

  it('las ediciones sin portada no se comprueban', async () => {
    const checkCover = vi.fn(async () => true)
    const main = await pickMainEdition([ed({ covers: [] }), ed({ covers: [-1] })], 'spa', checkCover)
    expect(main).toBeDefined()
    expect(checkCover).not.toHaveBeenCalled()
  })

  it('sin ediciones en el idioma pedido, undefined', async () => {
    const en = ed({ title: 'The Final Empire', isbn_13: ['9780765311788'] })
    expect(await pickMainEdition([en], 'spa', async () => true)).toBeUndefined()
  })
})

describe('idioma original', () => {
  it('el más frecuente entre las ediciones que no están en español', () => {
    const eds = [
      ed(),
      ed({ languages: lang('eng') }),
      ed({ languages: lang('eng') }),
      ed({ languages: lang('fre') }),
      ed({ languages: lang('spa') }),
    ]
    expect(originalLanguage(eds)).toBe('eng')
  })

  it('a igualdad, el de la edición más antigua', () => {
    const eds = [ed({ languages: lang('eng'), publish_date: '1990' }), ed({ languages: lang('rus'), publish_date: '1866' })]
    expect(originalLanguage(eds)).toBe('rus')
  })

  it('traduce los códigos alternativos de Open Library (fra → fre)', () => {
    expect(originalLanguage([ed({ languages: lang('fra') })])).toBe('fre')
  })

  it('solo en español, undefined', () => {
    expect(originalLanguage([ed(), ed()])).toBeUndefined()
    expect(originalLanguage([])).toBeUndefined()
  })
})

describe('de Open Library al modelo', () => {
  it('copia los campos y limpia el título', () => {
    const e = toEdition(
      {
        key: '/books/OL42M',
        title: 'El imperio final (Spanish Edition)',
        subtitle: 'Nacidos de la bruma 1',
        publishers: ['Nova', 'Ediciones B'],
        publish_date: 'March 2016',
        isbn_13: ['9788466658898'],
        isbn_10: ['8466658890'],
        number_of_pages: 672,
        covers: [-1, 55],
        physical_format: 'Tapa blanda',
        edition_name: 'Primera edición',
      },
      'OL1W',
    )
    expect(e).toEqual({
      id: 'OL42M',
      workId: 'OL1W',
      title: 'El imperio final',
      subtitle: 'Nacidos de la bruma 1',
      publisher: 'Nova',
      year: 2016,
      isbn13: '9788466658898',
      isbn10: '8466658890',
      pages: 672,
      coverId: 55,
      language: 'spa',
      format: 'Tapa blanda',
      editionName: 'Primera edición',
    })
  })

  it('cero páginas o sin portada válida quedan sin dato', () => {
    const e = toEdition({ key: '/books/OL1M', number_of_pages: 0, covers: [-1] }, 'OL1W')
    expect(e.pages).toBeUndefined()
    expect(e.coverId).toBeUndefined()
    expect(e.title).toBe('')
  })
})

describe('clave de editorial', () => {
  it('si lleva el sello entre paréntesis, manda el sello', () => {
    expect(publisherKey('Penguin Random House (Nova)')).toBe('nova')
  })

  it('quita «editorial», «ediciones», el país y la forma jurídica', () => {
    expect(publisherKey('Editorial Planeta, S.A.')).toBe('planeta')
    expect(publisherKey('Planeta México')).toBe('planeta')
    expect(publisherKey('Ediciones Minotauro')).toBe('minotauro')
    expect(publisherKey('Plaza & Janés')).toBe('plaza')
    expect(publisherKey('Tor Publishing Group')).toBe('tor')
  })

  it('sin editorial, cadena vacía', () => {
    expect(publisherKey(undefined)).toBe('')
    expect(publisherKey('')).toBe('')
  })
})

describe('arreglos tras la auditoría', () => {
  it('el título canónico suma también con el título sin limpiar («… (Spanish Edition)»)', () => {
    const base = { publishers: ['Nova'], publish_date: '2015', number_of_pages: 600, covers: [1], isbn_13: ['9788466658898'] }
    const eds = [
      { key: '/books/OL1M', title: 'El imperio final', ...base },
      { key: '/books/OL2M', title: 'El imperio final', ...base },
      { key: '/books/OL3M', title: 'El imperio final (Spanish Edition)', ...base },
    ]
    const ranked = rankEditions(eds, 'spa')
    const score = (k: string) => ranked.find((c) => c.edition.key === k)!.score
    expect(score('/books/OL3M')).toBe(score('/books/OL1M'))
  })

  it('el idioma en que se escribió cuenta el español (el original de «Pedro Páramo» es el español)', () => {
    const eds = [
      { key: '/books/OL1M', title: 'Pedro Páramo', publish_date: '1955', languages: [{ key: '/languages/spa' }] },
      { key: '/books/OL2M', title: 'Pedro Páramo', publish_date: '1994', languages: [{ key: '/languages/eng' }] },
      { key: '/books/OL3M', title: 'Pedro Páramo', publish_date: '2001', languages: [{ key: '/languages/eng' }] },
    ]
    expect(writtenLanguage(eds)).toBe('spa')
    expect(originalLanguage(eds)).toBe('eng') // la alternativa cuando no hay español sigue descartándolo
  })
})
