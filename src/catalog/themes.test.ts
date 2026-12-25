/**
 * El filtro de Explorar, con temas copiados de obras conocidas de Open Library (consultadas el
 * 25-12-2026): lo que salía mal y lo que tiene que seguir saliendo.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSlots } from './openLibrary'
import { explore } from './search'
import { themeKeeps, themeSearch } from './themes'
import { GENRES } from '../lib/genres'

const HARRY_POTTER = [
  'Fantasy',
  'Juvenile fiction',
  'Fiction',
  'Witches in fiction',
  'Wizards in fiction',
  "Children's stories",
  "Children's fiction",
  'Schools, fiction',
  'Fiction, fantasy, general',
  'Ficción juvenil',
]
const ART_OF_WAR = ['Military art and science', 'Strategy', 'Early works to 1800', 'War', 'Comic books, strips', 'History', 'Philosophy', 'Military history', 'Management', 'Leadership', 'Business', 'Success', 'Politics', 'China']
const HAUNTING_ADELINE = ['Dark romance', 'Stalking', 'Erotic fiction', 'Young adult fiction', 'Young adult works', 'Thrillers', 'Fiction, romance, erotic']
const HAMLET = ['English plays', 'Plays', 'Drama texts, plays', 'Comic books, strips, etc.', 'Graphic novels', "Children's fiction", 'Juvenile drama', ...Array.from({ length: 40 }, (_, i) => `Theme ${i}`)]
const NARUTO = ['Comic books, strips', 'Ninja', 'Manga', 'Fantasy', 'Graphic novels', 'Japan', 'Adventure']
const HUNGER_GAMES = ['Science fiction', 'Dystopian fiction', 'Young adult fiction', 'Young adult works', 'Survival, fiction']
const COSMOS = ['Popular works', 'Science', 'Cosmology', 'Planetary science', 'Astronomy, popular works']
const SELF_HELP = ['Popular works', 'Interpersonal relations', 'Man-woman relationships']
const DIARY = ['Jews', 'History', 'World War, 1939-1945', 'Biography', 'Diaries']
const WAR_NOVEL = ['World War, 1939-1945', 'Fiction', 'History', 'War stories, fiction']

describe('qué resultados se quedan al explorar', () => {
  it('cada género tiene sus temas', () => {
    for (const g of GENRES) expect(themeSearch(g.id), g.id).toMatch(/^subject:/)
  })

  it('Harry Potter no es ciencia ficción, pero sí fantasía e infantil', () => {
    expect(themeKeeps('scifi', HARRY_POTTER)).toBe(false)
    expect(themeKeeps('fantasy', HARRY_POTTER)).toBe(true)
    expect(themeKeeps('children', HARRY_POTTER)).toBe(true)
    expect(themeKeeps('scifi', HUNGER_GAMES)).toBe(true)
  })

  it('«El arte de la guerra» y «Hamlet», con alguna adaptación, no son cómic; un manga sí', () => {
    expect(themeKeeps('comics', ART_OF_WAR)).toBe(false)
    expect(themeKeeps('comics', HAMLET)).toBe(false)
    expect(themeKeeps('comics', NARUTO)).toBe(true)
  })

  it('una novela erótica para adultos no sale en juvenil ni en infantil', () => {
    expect(themeKeeps('youngAdult', HAUNTING_ADELINE)).toBe(false)
    expect(themeKeeps('children', [...HAUNTING_ADELINE, "Children's stories", "Children's fiction"])).toBe(false)
    expect(themeKeeps('youngAdult', HUNGER_GAMES)).toBe(true)
    // Con un solo tema del público no basta.
    expect(themeKeeps('youngAdult', ['Young adult fiction', 'Fantasy'])).toBe(false)
  })

  it('divulgación pide ciencia y no novelas; historia, como mucho una señal de ficción', () => {
    expect(themeKeeps('popularScience', COSMOS)).toBe(true)
    expect(themeKeeps('popularScience', SELF_HELP)).toBe(false)
    expect(themeKeeps('popularScience', ['Physics', 'Science fiction', 'Fiction, science fiction, general'])).toBe(false)
    expect(themeKeeps('history', DIARY)).toBe(true)
    expect(themeKeeps('history', WAR_NOVEL)).toBe(false)
  })

  it('narrativa admite los clásicos sin ningún género y quita los que son de otro', () => {
    expect(themeKeeps('literary', ['Social life and customs'])).toBe(true)
    expect(themeKeeps('literary', HARRY_POTTER)).toBe(false)
  })
})

describe('páginas de un tema', () => {
  const offsets: number[] = []
  // 40 por página, de 200: solo pasa el filtro uno de cada `every`.
  let every = 1
  let fail = 0
  beforeEach(() => {
    offsets.length = 0
    every = 1
    fail = Infinity
    resetSlots()
    vi.stubGlobal('fetch', async (url: string) => {
      const offset = Number(new URL(url).searchParams.get('offset'))
      offsets.push(offset)
      if (offsets.length > fail) return new Response('', { status: 400 })
      const docs = Array.from({ length: Math.min(40, 200 - offset) }, (_, i) => ({
        key: `/works/OL${offset + i + 1}W`,
        title: 'x',
        subject: (offset + i) % every ? ['Cooking'] : ['Fantasy', 'Fantasy fiction'],
      }))
      return Response.json({ numFound: 200, docs })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('con bastantes en la primera, una petición; la siguiente sigue desde lo que devolvió el servidor', async () => {
    every = 2
    const first = await explore('fantasy')
    expect(offsets).toEqual([0])
    expect(first).toMatchObject({ offset: 40, done: false })
    expect(first.hits).toHaveLength(20)
    await explore('fantasy', { offset: first.offset })
    expect(offsets).toEqual([0, 40])
  })

  it('si quedan pocos, pide más páginas, como mucho tres por toque', async () => {
    every = 20
    const res = await explore('fantasy')
    expect(offsets).toEqual([0, 40, 80])
    expect(res).toMatchObject({ offset: 120, done: false })
    expect(res.hits).toHaveLength(6)
  })

  it('al acabarse lo dice, y no repite los que ya había', async () => {
    const res = await explore('fantasy', { offset: 160, skip: ['OL161W'] })
    expect(res).toMatchObject({ offset: 200, done: true })
    expect(res.hits).toHaveLength(39)
  })

  it('si falla una página posterior, se queda con lo que había; si falla la primera, falla', async () => {
    every = 20
    fail = 1
    await expect(explore('fantasy')).resolves.toMatchObject({ offset: 40, done: false })
    offsets.length = 0
    fail = 0
    await expect(explore('fantasy')).rejects.toThrow()
  })
})
