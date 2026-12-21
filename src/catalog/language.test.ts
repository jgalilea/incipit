import { describe, expect, it } from 'vitest'
import { editionLanguage, isbnRegion } from './language'
import { cleanTitle, sameAuthor, similarity, splitTitle } from './text'

const ed = (title: string, publisher: string, isbn = '9788400000000') => ({ title, publishers: [publisher], isbn_13: [isbn] })

describe('idioma de una edición', () => {
  it('el marcado por Open Library manda', () => {
    expect(editionLanguage({ title: 'Dune', languages: [{ key: '/languages/eng' }] })).toBe('eng')
    expect(editionLanguage({ title: 'X', languages: [{ key: '/languages/eus' }] })).toBe('baq')
  })

  it('ISBN 978-84 es español salvo sellos o léxico catalanes, vascos o gallegos', () => {
    expect(editionLanguage(ed('La sombra del viento', 'Planeta'))).toBe('spa')
    expect(editionLanguage(ed('Entre dos fuegos', 'Oz Editorial'))).toBe('spa')
    expect(editionLanguage(ed('Me da igual', 'Anagrama'))).toBe('spa')
    expect(editionLanguage(ed('Las aventuras de D\'Artagnan', 'Austral'))).toBe('spa')
    expect(editionLanguage(ed('Inferno', 'Columna'))).toBe('cat')
    expect(editionLanguage(ed('Origen', 'labutxaca'))).toBe('cat')
    expect(editionLanguage(ed("L'ombra del vent", 'Edicions 62'))).toBe('cat')
    expect(editionLanguage(ed('La plaça del Diamant', 'Club Editor'))).toBe('cat')
    expect(editionLanguage(ed('Obabakoak', 'Elkar'))).toBe('baq')
    expect(editionLanguage(ed('Unha noite de inverno', 'Calquera'))).toBe('glg')
    expect(editionLanguage(ed('O lapis do carpinteiro', 'Xerais'))).toBe('glg')
  })

  it('región por el prefijo del ISBN', () => {
    expect(isbnRegion('9788408163435')).toBe('es-ES')
    expect(isbnRegion('8408163434')).toBe('es-ES')
    expect(isbnRegion('9786073100000')).toBe('es-AM')
    expect(isbnRegion('9780143034902')).toBe('en')
  })
})

describe('títulos y autores', () => {
  it('separa la saga como la exporta Goodreads', () => {
    expect(splitTitle('Origen (Robert Langdon, #5)')).toEqual({ title: 'Origen', series: 'Robert Langdon', seriesIndex: '5' })
    expect(splitTitle('Dune (Dune #1)')).toEqual({ title: 'Dune', series: 'Dune', seriesIndex: '1' })
  })

  it('limpia «Spanish Edition» y los títulos bilingües', () => {
    expect(cleanTitle('Casino Royale (Spanish Edition)')).toBe('Casino Royale')
    expect(cleanTitle('La espada rota / The Broken Sword')).toBe('La espada rota')
    expect(cleanTitle('The Broken Sword / La espada rota')).toBe('La espada rota')
  })

  it('compara autores por apellido, también con nombres alternativos', () => {
    expect(sameAuthor('Fiódor Dostoievski', ['Fyodor Dostoevsky', 'Fiódor Dostoievski'])).toBe(true)
    expect(sameAuthor('Frank Herbert', ['Brian Herbert'])).toBe(true)
    expect(sameAuthor('Frank Herbert', ['Andy Weir'])).toBe(false)
    expect(similarity('El imperio final', 'El Imperio Final')).toBe(1)
    expect(similarity('El imperio final', 'The Final Empire')).toBe(0.5)
  })
})
