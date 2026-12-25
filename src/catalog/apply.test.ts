import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/db'
import type { Book, Reading } from '../lib/model'
import { applyMatch, editionFields, mergeDuplicates, toWork } from './apply'
import type { MatchResult } from './match'
import type { OLEdition, OLWork } from './openLibrary'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

let seq = 0
const book = (o: Partial<Book> = {}): Book => ({
  id: `b${++seq}`,
  updatedAt: seq,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  title: 'El imperio final (Nacidos de la bruma, #1)',
  authors: ['Brandon Sanderson'],
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'goodreads',
  match: { state: 'pending', attempts: 1, sourceTitle: 'El imperio final (Nacidos de la bruma, #1)' },
  ...o,
})
const reading = (bookId: string, o: Partial<Reading> = {}): Reading => ({
  id: `r${++seq}`,
  bookId,
  start: null,
  end: null,
  result: 'finished',
  progress: [],
  updatedAt: seq,
  deleted: 0,
  ...o,
})

const olWork: OLWork = {
  key: '/works/OL1W',
  title: 'The Final Empire',
  authors: [{ author: { key: '/authors/OL1A' } }, {}],
  description: { value: 'Un mundo de ceniza.' },
  subjects: Array.from({ length: 25 }, (_, i) => `tema ${i}`),
  first_publish_date: 'July 2006',
}
const olEdition: OLEdition = {
  key: '/books/OL11M',
  title: 'El imperio final',
  publishers: ['Nova'],
  publish_date: '2016',
  isbn_13: ['9788466658898'],
  number_of_pages: 672,
  covers: [11],
}
const result = (o: Partial<MatchResult> = {}): MatchResult => ({
  found: true,
  workId: 'OL1W',
  work: olWork,
  authors: ['Brandon Sanderson'],
  via: 'search',
  confidence: 'medium',
  main: { edition: olEdition, score: 10, flags: [] },
  language: 'spa',
  fellBackToOriginal: false,
  editions: [olEdition],
  ...o,
})

describe('obra y campos de la edición', () => {
  it('toWork copia la obra: autores, claves, año, sinopsis y como mucho 20 temas', () => {
    const w = toWork(olWork, ['Brandon Sanderson'])
    expect(w).toMatchObject({
      id: 'OL1W',
      title: 'The Final Empire',
      authors: ['Brandon Sanderson'],
      authorKeys: ['/authors/OL1A'],
      firstPublishYear: 2006,
      description: 'Un mundo de ceniza.',
    })
    expect(w.subjects).toHaveLength(20)
    expect(w.fetchedAt).toBeGreaterThan(0)
  })

  it('editionFields no incluye lo que la edición no tiene', () => {
    const f = editionFields({ edition: { key: '/books/OL2M', title: 'Dune (Spanish Edition)' }, score: 0, flags: [] }, 'OL1W')
    expect(f).toEqual({ editionId: 'OL2M', title: 'Dune' })
    expect(Object.keys(f)).not.toContain('pages')
  })
})

describe('guardar un emparejamiento', () => {
  it('copia la edición al libro, guarda obra y edición y lo deja pendiente de completar', async () => {
    const b = book({ enrichedAt: 123 })
    await db.books.put(b)
    const id = await applyMatch(b.id, result())
    expect(id).toBe(b.id)
    const saved = (await db.books.get(b.id))!
    expect(saved).toMatchObject({
      workId: 'OL1W',
      editionId: 'OL11M',
      title: 'El imperio final',
      pages: 672,
      coverId: 11,
      isbn: '9788466658898',
      publisher: 'Nova',
      year: 2016,
      originalYear: 2006,
      language: 'es',
      match: { state: 'matched', confidence: 'medium', via: 'search', attempts: 1, sourceTitle: b.match!.sourceTitle },
    })
    expect(saved.enrichedAt).toBeUndefined()
    expect(saved.updatedAt).toBeGreaterThan(b.updatedAt)
    expect((await db.works.get('OL1W'))!.title).toBe('The Final Empire')
    expect((await db.editions.get('OL11M'))!.workId).toBe('OL1W')
  })

  it('conserva lo que el catálogo no tiene (las páginas de Goodreads) y el año original propio', async () => {
    const b = book({ pages: 688, originalYear: 2005 })
    await db.books.put(b)
    const edition = { ...olEdition, number_of_pages: undefined }
    await applyMatch(b.id, result({ main: { edition, score: 0, flags: [] } }))
    const saved = (await db.books.get(b.id))!
    expect(saved.pages).toBe(688)
    expect(saved.originalYear).toBe(2005)
  })

  it('conserva los datos de Wikidata que ya tuviera la obra', async () => {
    await db.works.put({ ...toWork(olWork, []), wikidataId: 'Q2778373', titleEs: 'El imperio final', wikipediaEs: 'El imperio final' })
    const b = book()
    await db.books.put(b)
    await applyMatch(b.id, result())
    expect(await db.works.get('OL1W')).toMatchObject({
      wikidataId: 'Q2778373',
      titleEs: 'El imperio final',
      wikipediaEs: 'El imperio final',
    })
  })

  it('otra obra: la saga de las fuentes (Wikidata, Open Library) se quita; la de Goodreads y la del usuario se quedan', async () => {
    for (const seriesSource of ['wikidata', 'openlibrary'] as const) {
      await db.books.put(book({ id: 'x', workId: 'OL9W', series: 'Otra saga', seriesIndex: '3', seriesSource }))
      await applyMatch('x', result())
      const saved = (await db.books.get('x'))!
      expect([saved.series, saved.seriesIndex, saved.seriesSource], seriesSource).toEqual([undefined, undefined, undefined])
    }
    for (const seriesSource of ['goodreads', 'manual'] as const) {
      await db.books.put(book({ id: 'y', workId: 'OL9W', series: 'Mi saga', seriesIndex: '1', seriesSource }))
      await applyMatch('y', result())
      expect((await db.books.get('y'))!, seriesSource).toMatchObject({ series: 'Mi saga', seriesIndex: '1', seriesSource })
    }
    // La misma obra (o la primera vez, sin obra: al añadir desde Buscar con la saga de Wikidata), se queda.
    await db.books.put(book({ id: 'z', workId: undefined, series: 'Nacidos de la bruma', seriesIndex: '1', seriesSource: 'wikidata' }))
    await applyMatch('z', result())
    expect((await db.books.get('z'))!.series).toBe('Nacidos de la bruma')
    await applyMatch('z', result())
    expect((await db.books.get('z'))!.series).toBe('Nacidos de la bruma')
  })

  it('con la edición fijada a mano en la misma obra, no cambia sus datos', async () => {
    const b = book({ workId: 'OL1W', editionId: 'OL99M', editionPinned: true, title: 'Mi edición', pages: 700, coverId: 9 })
    await db.books.put(b)
    await applyMatch(b.id, result())
    expect(await db.books.get(b.id)).toMatchObject({ editionId: 'OL99M', title: 'Mi edición', pages: 700, coverId: 9 })
  })

  it('si la edición fijada era de otra obra, sí se cambia', async () => {
    const b = book({ workId: 'OL7W', editionId: 'OL99M', editionPinned: true })
    await db.books.put(b)
    await applyMatch(b.id, result())
    expect(await db.books.get(b.id)).toMatchObject({ workId: 'OL1W', editionId: 'OL11M' })
  })

  it('sin edición principal, el título pasa a ser el de la obra', async () => {
    const b = book()
    await db.books.put(b)
    await applyMatch(b.id, result({ main: undefined }))
    const saved = (await db.books.get(b.id))!
    expect(saved.title).toBe('The Final Empire')
    expect(saved.editionId).toBeUndefined()
  })

  it('si se eligió el idioma original por falta de traducción, el libro queda en «original»', async () => {
    const b = book()
    await db.books.put(b)
    await applyMatch(b.id, result({ fellBackToOriginal: true }))
    expect((await db.books.get(b.id))!.language).toBe('original')
  })

  it('la revisión y la confianza pedidas mandan sobre las del emparejamiento', async () => {
    const b = book()
    await db.books.put(b)
    await applyMatch(b.id, result(), { reviewed: true, confidence: 'high' })
    expect((await db.books.get(b.id))!.match).toMatchObject({ confidence: 'high', reviewed: true })
  })

  it('sin autores en el catálogo, se quedan los del libro', async () => {
    const b = book({ authors: ['B. Sanderson'] })
    await db.books.put(b)
    await applyMatch(b.id, result({ authors: [] }))
    expect((await db.books.get(b.id))!.authors).toEqual(['B. Sanderson'])
  })

  it('un libro borrado no se toca', async () => {
    const b = book({ deleted: 1 })
    await db.books.put(b)
    expect(await applyMatch(b.id, result())).toBe(b.id)
    expect((await db.books.get(b.id))!.workId).toBeUndefined()
  })

  it('si ya había otro libro de la misma obra, se funden y devuelve el más antiguo', async () => {
    const old = book({ workId: 'OL1W', addedAt: '2020-01-01', goodreadsIds: ['1'] })
    const b = book({ addedAt: '2024-01-01', goodreadsIds: ['2'] })
    await db.books.bulkPut([old, b])
    expect(await applyMatch(b.id, result())).toBe(old.id)
    expect((await db.books.get(b.id))!.deleted).toBe(1)
    expect((await db.books.get(old.id))!.goodreadsIds).toEqual(['1', '2'])
  })
})

describe('fundir duplicados', () => {
  it('sin obra o sin gemelos, no hace nada', async () => {
    const a = book()
    const b = book({ workId: 'OL1W' })
    await db.books.bulkPut([a, b])
    expect(await mergeDuplicates(a)).toBe(a.id)
    expect(await mergeDuplicates(b)).toBe(b.id)
    expect((await db.books.get(b.id))!.deleted).toBe(0)
  })

  it('los libros borrados no cuentan como gemelos', async () => {
    const a = book({ workId: 'OL1W', addedAt: '2020-01-01', deleted: 1 })
    const b = book({ workId: 'OL1W', addedAt: '2024-01-01' })
    await db.books.bulkPut([a, b])
    expect(await mergeDuplicates(b)).toBe(b.id)
  })

  it('queda el más antiguo con todas las lecturas, la mejor nota y las notas juntas', async () => {
    const old = book({
      workId: 'OL1W',
      addedAt: '2019-05-01',
      status: 'toRead',
      rating: 6,
      notes: 'Primera nota',
      goodreadsIds: ['1'],
      imported: { review: 'Reseña vieja' },
    })
    const dup = book({
      workId: 'OL1W',
      addedAt: '2022-02-02',
      status: 'read',
      rating: 9,
      notes: 'Segunda nota',
      pages: 672,
      goodreadsIds: ['2', '1'],
      imported: { privateNotes: 'Privada' },
    })
    const r1 = reading(dup.id, { end: '2022-03-01' })
    const r2 = reading(dup.id, { end: '2021-01-01', deleted: 1 })
    await db.books.bulkPut([old, dup])
    await db.readings.bulkPut([r1, r2])

    expect(await mergeDuplicates(dup)).toBe(old.id)
    const kept = (await db.books.get(old.id))!
    expect(kept).toMatchObject({
      status: 'read',
      rating: 9,
      notes: 'Primera nota\n\nSegunda nota',
      imported: { review: 'Reseña vieja', privateNotes: 'Privada' },
      goodreadsIds: ['1', '2'],
      pages: 672,
      deleted: 0,
    })
    expect((await db.books.get(dup.id))!.deleted).toBe(1)
    // La lectura viva se mueve; la borrada se queda donde estaba.
    expect((await db.readings.get(r1.id))!.bookId).toBe(old.id)
    expect((await db.readings.get(r2.id))!.bookId).toBe(dup.id)
  })

  it('solo puede quedar una lectura abierta: la del que se mueve pasa a abandonada', async () => {
    const old = book({ workId: 'OL1W', addedAt: '2019-05-01', status: 'reading' })
    const dup = book({ workId: 'OL1W', addedAt: '2022-02-02', status: 'reading' })
    const mine = reading(old.id, { start: '2026-12-01', result: 'ongoing' })
    const theirs = reading(dup.id, { start: '2026-11-01', result: 'ongoing' })
    await db.books.bulkPut([old, dup])
    await db.readings.bulkPut([mine, theirs])
    await mergeDuplicates(old)
    expect((await db.readings.get(mine.id))!.result).toBe('ongoing')
    expect(await db.readings.get(theirs.id)).toMatchObject({ bookId: old.id, result: 'abandoned' })
    expect((await db.books.get(old.id))!.status).toBe('reading')
  })

  it('si el que queda no tenía lectura abierta, la abierta del otro sigue abierta', async () => {
    const old = book({ workId: 'OL1W', addedAt: '2019-05-01', status: 'read' })
    const dup = book({ workId: 'OL1W', addedAt: '2022-02-02', status: 'reading' })
    const done = reading(old.id, { end: '2020-01-01' })
    const open = reading(dup.id, { start: '2026-12-01', result: 'ongoing' })
    await db.books.bulkPut([old, dup])
    await db.readings.bulkPut([done, open])
    await mergeDuplicates(dup)
    expect((await db.readings.get(open.id))!.result).toBe('ongoing')
    expect((await db.books.get(old.id))!.status).toBe('reading')
  })

  it('sin reseñas ni notas privadas, no deja un «imported» vacío', async () => {
    const old = book({ workId: 'OL1W', addedAt: '2019-05-01' })
    const dup = book({ workId: 'OL1W', addedAt: '2022-02-02' })
    await db.books.bulkPut([old, dup])
    await mergeDuplicates(dup)
    expect((await db.books.get(old.id))!.imported).toBeUndefined()
    expect((await db.books.get(old.id))!.status).toBe('toRead')
  })
})

describe('géneros al cambiar de obra', () => {
  const genres = { ids: ['scifi' as const], source: 'auto' as const }

  it('los automáticos de la obra anterior no se quedan; los puestos a mano, sí; en la misma obra, se mantienen', async () => {
    await db.books.bulkPut([
      book({ id: 'auto', workId: 'OL9W', genres }),
      book({ id: 'manual', workId: 'OL8W', genres: { ids: ['horror'], source: 'manual' } }),
    ])
    await applyMatch('auto', result())
    expect((await db.books.get('auto'))!.genres).toBeUndefined()
    await db.books.delete('auto')
    await applyMatch('manual', result())
    expect((await db.books.get('manual'))!.genres).toEqual({ ids: ['horror'], source: 'manual' })
    await db.books.clear()
    await db.books.put(book({ id: 'misma', workId: 'OL1W', genres }))
    await applyMatch('misma', result())
    expect((await db.books.get('misma'))!.genres).toEqual(genres)
  })
})
