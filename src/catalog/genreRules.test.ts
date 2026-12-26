import { describe, expect, it } from 'vitest'
import { genresFromSources, genresOfTerm } from './genreRules'
import { authorsAndGenre } from '../lib/genres'
import type { Book } from '../lib/model'

describe('términos de las fuentes', () => {
  it('reconoce español, inglés y francés, con o sin tildes', () => {
    expect(genresOfTerm('Literatura fantástica')).toEqual(['fantasy'])
    expect(genresOfTerm('Fantasy fiction')).toEqual(['fantasy'])
    expect(genresOfTerm('Ciencia-ficción')).toEqual(['scifi'])
    expect(genresOfTerm('Roman de science-fiction')).toEqual(['scifi'])
    expect(genresOfTerm('Novelas policíacas')).toEqual(['crime'])
    expect(genresOfTerm('literatura policiaca')).toEqual(['crime'])
    expect(genresOfTerm('Poesía española')).toEqual(['poetry'])
    expect(genresOfTerm('Novelas gráficas')).toEqual(['comics'])
    expect(genresOfTerm('Physics, popular works')).toEqual(['popularScience'])
    expect(genresOfTerm('Divulgación científica')).toEqual(['popularScience'])
    expect(genresOfTerm('Ciencia ficción fantástica')).toEqual(['scifi', 'fantasy'])
  })

  it('ignora el ruido y lo que solo se parece', () => {
    for (const term of [
      'Reading Level-Grade 11',
      'science fiction, fantasy, horror',
      'New York Times bestseller',
      'Series: Penguin Classics',
      'collectionid:dbrl',
      'Comics adaptations',
      'Government policies',
      'Cryptographers',
      'Comic novel',
    ])
      expect(genresOfTerm(term), term).toEqual([])
    expect(genresOfTerm('Terrorism, fiction')).toEqual([])
  })
})

describe('los géneros de un libro', () => {
  it('Wikidata y la BNE pesan más que Open Library, y el primero es el principal', () => {
    expect(genresFromSources({ wikidata: ['fantasía'], openLibrary: ['Adventure', 'Adventure stories', 'Aventuras'] })).toEqual([
      'fantasy',
      'adventure',
    ])
    expect(genresFromSources({ bne: ['Novelas policiacas', 'Novelas de suspense'], openLibrary: ['Thriller', 'Fiction, thrillers'] })[0]).toBe(
      'thriller',
    )
  })

  it('un solo tema de Open Library no basta; dos sí', () => {
    expect(genresFromSources({ openLibrary: ['Horror'] })).toEqual([])
    expect(genresFromSources({ openLibrary: ['Horror', 'Horror stories'] })).toEqual(['horror'])
  })

  it('como mucho tres, y Juvenil e Infantil nunca delante de otro', () => {
    const ids = genresFromSources({
      wikidata: ['literatura juvenil', 'literatura juvenil', 'fantasía', 'terror', 'novela de aventuras', 'humor'],
    })
    expect(ids).toHaveLength(3)
    expect(ids).not.toContain('youngAdult')
    expect(genresFromSources({ wikidata: ['literatura juvenil', 'literatura juvenil'], openLibrary: ['Fantasy', 'Fantasy fiction'] })).toEqual([
      'fantasy',
      'youngAdult',
    ])
    expect(genresFromSources({ wikidata: ['literatura infantil'] })).toEqual(['children'])
  })

  it('sin fuentes, nada', () => {
    expect(genresFromSources({})).toEqual([])
    expect(genresFromSources({ wikidata: [], bne: [], openLibrary: ['Fiction', 'Social life and customs'] })).toEqual([])
  })
})

describe('autores y género principal en las filas', () => {
  const book = (authors: string[], ids: string[]) => ({ authors, genres: { ids, source: 'auto' } }) as unknown as Book
  it('solo el principal, y sin separador suelto si falta algo', () => {
    expect(authorsAndGenre(book(['Inés Vidal', 'Teo Marín'], ['fantasy', 'adventure']))).toBe('Inés Vidal, Teo Marín · Fantasía')
    expect(authorsAndGenre(book(['Inés Vidal'], []))).toBe('Inés Vidal')
    expect(authorsAndGenre(book([], ['essay']))).toBe('Ensayo')
  })
})
