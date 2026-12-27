/**
 * Lo que se guarda de las ediciones (fase 5): solo los campos que la app lee, y con ellos sale todo igual.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { originalLanguage, pickMainEdition, rankEditions, toEdition, writtenLanguage } from './edition'
import { seriesFromEditions } from './olSeries'
import { getEditions, resetSlots, trimEditions, type OLEdition } from './openLibrary'

beforeEach(async () => {
  await db.delete()
  await db.open()
  resetSlots()
})
afterEach(() => vi.unstubAllGlobals())

/** Ediciones variadas, con lo que Open Library añade y la app no usa (azar con semilla). */
function editions(seed: number, n: number): OLEdition[] {
  const random = (k: number) => (seed = (seed * 48271) % 2147483647) % k
  const pick = <T>(list: T[]) => list[random(list.length)]!
  return Array.from({ length: n }, (_, i) => {
    const e: Record<string, unknown> = {
      key: `/books/OL${i + 1}M`,
      title: pick(['Dune', 'Dune (Spanish Edition)', 'Duna', 'Dune ilustrado', undefined]),
      subtitle: pick([undefined, 'Edición especial']),
      publishers: pick([['Debolsillo'], ['Acervo'], ['Independently published'], undefined]),
      publish_date: pick(['1975', 'June 2019', '2021', undefined]),
      isbn_13: pick([['9788466353779'], ['9780441013593'], undefined]),
      isbn_10: pick([['8466353771'], undefined]),
      number_of_pages: pick([784, 412, 0, undefined]),
      covers: pick([[i + 1], [-1], [], undefined]),
      languages: pick([[{ key: '/languages/spa' }], [{ key: '/languages/eng' }], undefined]),
      physical_format: pick(['Tapa blanda', 'ebook', undefined]),
      edition_name: pick([undefined, '1a ed.']),
      series: pick([['Crónicas de Dune, #1'], ['Booket'], ['Dune Chronicles ; 2'], undefined]),
      works: [{ key: '/works/OL1W' }],
      // Lo que no se usa, del tamaño de lo que manda Open Library (como `bulky` en las pruebas e2e).
      type: { key: '/type/edition' },
      authors: [{ key: '/authors/OL1A' }],
      identifiers: { goodreads: ['1234567'], librarything: ['7654321'] },
      classifications: {},
      lc_classifications: ['PQ6676.U37 S66 2001'],
      dewey_decimal_class: ['863/.64'],
      source_records: ['marc:marc_loc_updates/v36.i21.records.utf8:1234567:890', 'amazon:0441013597', 'bwb:9781234567897'],
      table_of_contents: Array.from({ length: 6 }, (_, c) => ({ level: 0, title: `Capítulo ${c + 1} del libro`, pagenum: String(c * 30) })),
      notes: { type: '/type/text', value: 'Includes bibliographical references and index of the original work.' },
      latest_revision: 9,
      revision: 9,
      created: { type: '/type/datetime', value: '2008-04-01T03:28:50.625462' },
      last_modified: { type: '/type/datetime', value: '2024-01-12T10:00:00.000000' },
    }
    for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k]
    return e as unknown as OLEdition
  })
}

describe('recorte de las ediciones', () => {
  it('quita lo que no se usa', () => {
    const [full] = editions(3, 1)
    const [cut] = trimEditions({ size: 1, entries: [full] }).entries!
    for (const k of ['type', 'source_records', 'table_of_contents', 'notes', 'last_modified']) expect(cut).not.toHaveProperty(k)
  })

  it('todo lo que se calcula con ellas sale igual', async () => {
    const check = async (id: number) => id % 3 !== 0
    for (let seed = 1; seed <= 300; seed++) {
      const full = editions(seed, 1 + (seed % 25))
      const cut = trimEditions({ entries: full }).entries!
      const about = async (list: OLEdition[]) => ({
        series: seriesFromEditions(list),
        original: originalLanguage(list),
        written: writtenLanguage(list),
        each: list.map((e) => toEdition(e, 'OL1W')),
        ranked: (['spa', 'eng'] as const).flatMap((l) =>
          (['ES', 'MX'] as const).map((c) => rankEditions(list, l, c).map((x) => [x.edition.key, x.score, x.flags, x.language])),
        ),
        main: await Promise.all(
          (['spa', 'eng'] as const).map(async (l) => {
            const m = await pickMainEdition(list, l, check)
            return m && { ...m, edition: toEdition(m.edition, 'OL1W') }
          }),
        ),
      })
      expect(await about(cut), `semilla ${seed}`).toEqual(await about(full))
    }
  })

  it('lo que se guarda y se devuelve de una lista va recortado; lo ya guardado entero sigue valiendo', async () => {
    const entries = editions(11, 3)
    const fetch = vi.fn(async () => new Response(JSON.stringify({ size: 3, entries, links: { self: '/x' } })))
    vi.stubGlobal('fetch', fetch)
    const got = await getEditions('OL1W', { persist: true })
    const stored = (await db.http.toArray())[0]!.body as { entries: object[] }
    expect(stored).toEqual({ size: 3, entries: got })
    expect(got[0]).not.toHaveProperty('source_records')
    expect(JSON.stringify(stored).length).toBeLessThan(JSON.stringify({ entries }).length * 0.5)

    await db.http.put({ url: 'https://openlibrary.org/works/OL2W/editions.json?limit=200&offset=0', body: { entries }, fetchedAt: Date.now() })
    expect(await getEditions('OL2W', { persist: true })).toEqual(entries)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
