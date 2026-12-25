import { describe, expect, it } from 'vitest'
import { authorName, bneTitleFits, parseMarc } from './bne'
import { authorCountries, parseDetails, pickSeries } from './wikidata'

const marc = (fields: string) =>
  `<?xml version="1.0"?><searchRetrieveResponse><records><record><recordData><record xmlns="http://www.loc.gov/MARC21/slim">${fields}</record></recordData></record></records></searchRetrieveResponse>`
const df = (tag: string, subs: Record<string, string>) =>
  `<datafield tag="${tag}" ind1=" " ind2=" ">${Object.entries(subs)
    .map(([c, v]) => `<subfield code="${c}">${v}</subfield>`)
    .join('')}</datafield>`

describe('BNE', () => {
  it('lee título, páginas, editorial y año del MARC', () => {
    const xml = marc(
      df('245', { a: 'Jurassic Park /', c: 'Michael Crichton ; traducción de Daniel Yagolkolwski' }) +
        df('264', { a: 'Barcelona :', b: 'DeBolsillo,', c: '[2018]' }) +
        df('300', { a: '466 páginas ;', c: '19 cm' }),
    )
    expect(parseMarc(xml)).toEqual({ title: 'Jurassic Park', pages: 466, publisher: 'DeBolsillo', year: 2018 })
  })

  it('sin registros devuelve null', () => {
    expect(parseMarc('<searchRetrieveResponse><numberOfRecords>0</numberOfRecords></searchRetrieveResponse>')).toBeNull()
  })

  it('desconfía del título si no se parece en nada al libro (ISBN de otro libro)', () => {
    expect(bneTitleFits('Jurassic Park', ['Parque Jurásico', 'Jurassic Park'])).toBe(true)
    expect(bneTitleFits('El principito', ['Principito'])).toBe(true)
    expect(bneTitleFits('Casa', ['Binti'])).toBe(false)
    // Un tercer tomo con el título del primero: comparte una palabra, no la mayoría.
    expect(bneTitleFits('La sombra de los dioses', ['La furia de los dioses', 'Hermanos de sangre nº 03/03 La furia de los dioses'])).toBe(
      false,
    )
    expect(bneTitleFits('Lobos del Calla', ['La torre oscura V : lobos del Calla. - 4'])).toBe(true)
    expect(bneTitleFits('Un árbol de noche y otros relatos', ['En el corazón del mar', 'In the Heart of the Sea'])).toBe(false)
  })
})

describe('Wikidata', () => {
  it('de varias sagas, la concreta con número y en español; nunca el universo', () => {
    const picked = pickSeries([
      { item: 'Q1', name: 'Cosmere', spanish: false, index: '1' },
      { item: 'Q2', name: 'Nacidos de la bruma', spanish: true, index: '1' },
    ])
    expect(picked?.name).toBe('Nacidos de la bruma')
    expect(pickSeries([{ item: 'Q3', name: 'Metro 2033 universe', spanish: false }])?.name).toBe('Metro 2033 universe')
  })

  it('junta las filas de la consulta en una ficha', () => {
    const v = (value: string) => ({ value })
    const info = parseDetails([
      {
        w: v('http://www.wikidata.org/entity/Q2778373'),
        es: v('El imperio final'),
        s: v('http://www.wikidata.org/entity/Q268100'),
        ses: v('Nacidos de la bruma'),
        n: v('1'),
        wiki: v('https://es.wikipedia.org/wiki/El_imperio_final'),
        a: v('http://www.wikidata.org/entity/Q1'),
        born: v('Estados Unidos'),
      },
      {
        w: v('http://www.wikidata.org/entity/Q2778373'),
        es: v('El imperio final'),
        s: v('http://www.wikidata.org/entity/Q18535364'),
        sen: v('Cosmere'),
        n: v('1'),
        a: v('http://www.wikidata.org/entity/Q1'),
        citizen: v('Estados Unidos'),
      },
    ])
    expect(info).toEqual({
      item: 'Q2778373',
      titleEs: 'El imperio final',
      series: { item: 'Q268100', name: 'Nacidos de la bruma', spanish: true, index: '1', labels: ['Nacidos de la bruma'] },
      countries: ['Estados Unidos'],
      wikipediaEs: 'El imperio final',
    })
    expect(parseDetails([])).toBeNull()
  })

  it('la saga con solo etiqueta multilingüe (mul), como «Harry Potter», también vale', () => {
    const v = (value: string) => ({ value })
    const info = parseDetails([
      { w: v('http://www.wikidata.org/entity/Q43361'), s: v('http://www.wikidata.org/entity/Q8337'), smul: v('Harry Potter'), n: v('1') },
    ])
    expect(info?.series).toEqual({ item: 'Q8337', name: 'Harry Potter', spanish: true, index: '1', labels: ['Harry Potter'] })
  })
})

describe('países de los autores', () => {
  const v = (value: string) => ({ value })
  const a = (id: string) => v(`http://www.wikidata.org/entity/${id}`)
  it('uno por autor: donde nació, no todas sus nacionalidades (un irlandés sumaba cinco)', () => {
    const joyce = ['Irlanda', 'Reino Unido', 'Francia'].map((c) => ({ a: a('Q6882'), born: v('Irlanda'), citizen: v(c) }))
    expect(authorCountries(joyce)).toEqual(['Irlanda'])
  })
  it('sin lugar de nacimiento, su nacionalidad; con dos autores, dos países', () => {
    const rows = [{ a: a('Q1'), citizen: v('Reino Unido') }, { a: a('Q2'), born: v('Rusia'), citizen: v('Estados Unidos') }, { a: a('Q3') }]
    expect(authorCountries(rows)).toEqual(['Reino Unido', 'Rusia'])
  })
  it('dos autores del mismo país cuentan uno', () => {
    expect(
      authorCountries([
        { a: a('Q1'), born: v('España') },
        { a: a('Q2'), born: v('España') },
      ]),
    ).toEqual(['España'])
  })
})

describe('BNE: XML más variado', () => {
  it('registro con prefijo y entidades numéricas, sin desescapar dos veces', async () => {
    const { parseMarc, unescape } = await import('./bne')
    const xml = `<r><marc:record xmlns:marc="http://www.loc.gov/MARC21/slim"><marc:datafield tag="245" ind1="1" ind2="0"><marc:subfield code="a">Cr&#243;nica de una muerte &amp;lt;anunciada&amp;gt; /</marc:subfield></marc:datafield><marc:datafield tag="300" ind1=" " ind2=" "><marc:subfield code="a">137 p&#xE1;ginas</marc:subfield></marc:datafield></marc:record></r>`
    expect(parseMarc(xml)).toMatchObject({ title: 'Crónica de una muerte &lt;anunciada&gt;', pages: 137 })
    expect(unescape('&amp;lt;')).toBe('&lt;')
    expect(unescape('&#233;&#x00F1;&amp;')).toBe('éñ&')
  })
})

describe('BNE: géneros y materias', () => {
  it('junta todos los campos 655 y 653', () => {
    const xml = marc(
      df('245', { a: 'Origen' }) +
        df('655', { a: 'Novelas policiacas' }) +
        df('655', { a: 'Novelas de suspense' }) +
        df('653', { a: 'Inteligencia artificial', b: 'no' }),
    )
    expect(parseMarc(xml)!.genres).toEqual(['Novelas policiacas', 'Novelas de suspense', 'Inteligencia artificial'])
  })

  it('sin ellos no hay campo', () => {
    expect(parseMarc(marc(df('245', { a: 'Origen' })))!.genres).toBeUndefined()
  })
})

describe('BNE: autor', () => {
  it('el campo 100 se da la vuelta: «Vidal, Inés» es «Inés Vidal»', () => {
    expect(authorName('Vidal, Inés,')).toBe('Inés Vidal')
    expect(authorName('Tolkien, J. R. R.')).toBe('J. R. R. Tolkien')
    expect(authorName('García Márquez, Gabriel (1927-2014).')).toBe('Gabriel García Márquez')
    expect(authorName('Platón.')).toBe('Platón')
    expect(authorName(undefined)).toBeUndefined()
    expect(parseMarc(marc(df('100', { a: 'Vidal, Inés,' }) + df('245', { a: 'La casa vacía /' })))).toMatchObject({ author: 'Inés Vidal' })
  })
})
