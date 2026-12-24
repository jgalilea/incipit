/**
 * Autores en alfabeto latino (decidido con el usuario el 23-12-2026): los que
 * vienen en otro alfabeto se romanizan con Wikidata (multilingüe o inglés), sin
 * traducirlos al español; los demás no se tocan.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { isLatinName } from '../lib/names'
import { catalogAuthors, latinAuthorsOfWork, romanize, romanizeWith } from './authors'
import { resetSlots } from './openLibrary'
import { romanizeHits, type SearchHit } from './search'
import { latinAuthorNames, resetAuthorNames, resetWikidataRoute } from './wikidata'

/** Wikidata y Open Library simulados: qué nombres tiene cada autor (por su id de Open Library). */
const WD: Record<string, { mul?: string; en?: string }> = {
  OL26783A: { en: 'Leo Tolstoy' },
  OL382524A: { mul: 'Haruki Murakami', en: 'Haruki Murakami (en)' },
  OL22242A: { en: 'Fyodor Dostoyevsky' },
  OL9A: { en: 'Фёдор (sin romanizar)' },
}
const OL: Record<string, unknown> = {
  '/works/OL1W.json': { key: '/works/OL1W', title: 'Crimen y castigo', authors: [{ author: { key: '/authors/OL22242A' } }, { author: { key: '/authors/OL8A' } }] },
  '/authors/OL22242A.json': { name: 'Фёдор Достоевский', personal_name: 'Fyodor Mikhaylovich Dostoyevsky', alternate_names: ['Фёдор Михайлович Достоевский', 'Dostoevsky'] },
  '/authors/OL8A.json': { name: 'Чехов', personal_name: 'Chekhov, Anton' },
}

let queries: string[] = []
beforeEach(async () => {
  await db.delete()
  await db.open()
  resetSlots()
  resetWikidataRoute()
  resetAuthorNames()
  queries = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.hostname === 'query.wikidata.org') {
      const q = url.searchParams.get('query')!
      queries.push(q)
      const ids = [...q.matchAll(/"(OL\d+A)"/g)].map((m) => m[1]!)
      const bindings = ids
        .filter((id) => WD[id])
        .map((id) => ({
          olid: { value: id },
          ...(WD[id]!.mul ? { mul: { value: WD[id]!.mul } } : {}),
          ...(WD[id]!.en ? { en: { value: WD[id]!.en } } : {}),
        }))
      return Response.json({ results: { bindings } })
    }
    const body = OL[url.pathname]
    return body ? Response.json(body) : new Response('{}', { status: 404 })
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('¿está en alfabeto latino?', () => {
  it('sí con acentos y letras de otras lenguas latinas; no con cirílico, griego, japonés o árabe', () => {
    for (const n of ['Leo Tolstoy', 'J. R. R. Tolkien', 'Ngũgĩ wa Thiong’o', 'Sławomir Mrożek', 'Halldór Laxness', 'Çağlar', '']) expect(isLatinName(n), n).toBe(true)
    for (const n of ['Лев Толстой', 'Νίκος Καζαντζάκης', '村上春樹', 'نجيب محفوظ', 'Leo Толстой']) expect(isLatinName(n), n).toBe(false)
  })
})

describe('nombres de Wikidata', () => {
  it('el multilingüe y, si no, el inglés; nunca uno en otro alfabeto; una sola consulta y solo con ids válidos', async () => {
    const names = await latinAuthorNames(['OL26783A', 'OL382524A', 'OL9A', 'OL5W', 'OL1A" } ?x {'])
    expect(Object.fromEntries(names)).toEqual({ OL26783A: 'Leo Tolstoy', OL382524A: 'Haruki Murakami' })
    expect(queries).toHaveLength(1)
    expect(queries[0]).not.toContain('OL5W')
    expect(queries[0]).not.toContain('?x {')
    expect(await latinAuthorNames([])).toEqual(new Map())
    expect(queries).toHaveLength(1)
  })
})

describe('romanizar', () => {
  it('los de otro alfabeto, con Wikidata o, si no, con su nombre personal; los latinos, igual', async () => {
    const names = await romanize([
      { name: 'Лев Толстой', key: '/authors/OL26783A' },
      { name: 'Leo Tolstoy', key: '/authors/OL26783A' },
      { name: 'Чехов', key: 'OL8A', doc: { personal_name: 'Chekhov, Anton' } },
      { name: 'Безымянный', key: 'OL7A' },
      { name: 'Без ключа' },
    ])
    expect(names).toEqual(['Leo Tolstoy', 'Leo Tolstoy', 'Anton Chekhov', 'Безымянный', 'Без ключа'])
  })

  it('si todos están en alfabeto latino, no pregunta a nadie', async () => {
    expect(await romanize([{ name: 'Carmen Laforet', key: 'OL5A' }])).toEqual(['Carmen Laforet'])
    expect(queries).toHaveLength(0)
  })

  it('si Wikidata falla, se quedan como estaban (o con su nombre personal)', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('sin red')
    })
    const names = await romanize(
      [
        { name: 'Лев Толстой', key: 'OL26783A' },
        { name: 'Чехов', key: 'OL8A', doc: { personal_name: 'Chekhov, Anton' } },
      ],
      { retries: 0 },
    )
    expect(names).toEqual(['Лев Толстой', 'Anton Chekhov'])
  })

  it('los resultados de Buscar: devuelve solo los que cambian, con los autores en su orden', async () => {
    const hits: SearchHit[] = [
      { workId: 'OL1W', title: 'Guerra y paz', authors: ['Лев Толстой', 'Lydia Kuper'], authorKeys: ['OL26783A', 'OL2A'], editions: 1 },
      { workId: 'OL2W', title: 'Tokio blues', authors: ['村上春樹'], authorKeys: ['OL382524A'], editions: 1 },
      { workId: 'OL3W', title: 'Nada', authors: ['Carmen Laforet'], authorKeys: ['OL5A'], editions: 1 },
    ]
    const fixed = await romanizeHits(hits)
    expect(fixed.map((h) => [h.workId, h.authors])).toEqual([
      ['OL1W', ['Leo Tolstoy', 'Lydia Kuper']],
      ['OL2W', ['Haruki Murakami']],
    ])
    expect(queries).toHaveLength(1)
    expect(await romanizeHits([hits[2]!])).toEqual([])
  })

  it('los autores de un libro, según los de su obra: por el nombre (también los alternativos) o por su posición', async () => {
    const work = await latinAuthorsOfWork('OL1W')
    expect(work).toEqual([
      { native: ['Фёдор Достоевский', 'Фёдор Михайлович Достоевский'], latin: 'Fyodor Dostoyevsky' },
      { native: ['Чехов'], latin: 'Anton Chekhov' },
    ])
    expect(romanizeWith(['Фёдор Михайлович Достоевский'], work)).toEqual(['Fyodor Dostoyevsky'])
    // Por posición, solo con un autor a cada lado: si no, podía ponerle a uno el nombre de otro.
    expect(romanizeWith(['Juan López-Morillas', 'А. Чехов'], work)).toEqual(['Juan López-Morillas', 'А. Чехов'])
    expect(romanizeWith(['Мария Иванова', 'Фёдор Достоевский'], work)).toEqual(['Мария Иванова', 'Fyodor Dostoyevsky'])
    expect(romanizeWith(['Ф. Достоевский'], [work[0]!])).toEqual(['Fyodor Dostoyevsky'])
    expect(romanizeWith(['Leo Tolstoy'], work)).toEqual(['Leo Tolstoy'])
  })
})

describe('romanizar: fallos, caché y emparejar (segunda revisión)', () => {
  it('lo preguntado se recuerda por autor: otra búsqueda con los mismos autores no vuelve a preguntar', async () => {
    await latinAuthorNames(['OL26783A', 'OL9A'])
    await latinAuthorNames(['OL26783A', 'OL9A'])
    expect(queries).toHaveLength(1)
    // Solo pregunta por el nuevo.
    expect(Object.fromEntries(await latinAuthorNames(['OL26783A', 'OL382524A']))).toEqual({ OL26783A: 'Leo Tolstoy', OL382524A: 'Haruki Murakami' })
    expect(queries).toHaveLength(2)
    expect(queries[1]).not.toContain('OL26783A')
  })

  it('en modo estricto (completar un libro), si Wikidata falla y queda alguno sin romanizar, error', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(romanize([{ name: 'Лев Толстой', key: 'OL26783A' }], { strict: true })).rejects.toBeTruthy()
    // Si el nombre personal lo arregla, no hace falta.
    expect(await romanize([{ name: 'Чехов', key: 'OL8A', doc: { personal_name: 'Chekhov, Anton' } }], { strict: true })).toEqual(['Anton Chekhov'])
  })

  it('emparejar no cambia autores en alfabeto latino por otros que no lo están', () => {
    expect(catalogAuthors(['Leo Tolstoy'], ['Лев Толстой'])).toEqual(['Leo Tolstoy'])
    expect(catalogAuthors(['Leo Tolstoy'], ['Leo Tolstoy', 'Lydia Kuper'])).toEqual(['Leo Tolstoy', 'Lydia Kuper'])
    expect(catalogAuthors(['Лев Толстой'], ['Лев Толстой'])).toEqual(['Лев Толстой'])
    expect(catalogAuthors(['Autor'], [])).toEqual(['Autor'])
  })
})
