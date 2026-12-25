/**
 * Idioma de una edición. Open Library lo marca muchas veces, pero en las
 * ediciones españolas falta a menudo: entonces se deduce del ISBN (978-84,
 * España; 978-950/987/607…, América) y del título.
 *
 * Los prefijos de cada país, en src/lib/countries.ts.
 *
 * Ojo: las ediciones en catalán, euskera y gallego también llevan 978-84
 * (en la prueba real se colaron Columna para «Inferno» y labutxaca para
 * «Origen»). Se detectan por su editorial y por su léxico.
 */
import { isbnCountry, isOtherSpanishIsbn } from '../lib/countries'
import { guessTitleLanguage, normalize } from './text'

/** Códigos de Open Library (ISO 639-2/B). */
export type LangCode = 'spa' | 'cat' | 'baq' | 'glg' | 'eng' | 'fre' | 'ger' | 'ita' | 'por' | 'ind' | 'jpn' | string

export interface EditionLike {
  title?: string
  subtitle?: string
  publishers?: string[]
  isbn_13?: string[]
  isbn_10?: string[]
  languages?: { key: string }[]
}

export const isbnOf = (e: EditionLike) => e.isbn_13?.[0] ?? e.isbn_10?.[0] ?? ''

const to13 = (isbn: string) => (isbn.length === 10 ? `978${isbn}` : isbn)

export type IsbnRegion = 'es-ES' | 'es-AM' | 'en' | 'fr' | 'de' | 'id' | 'other' | null

/** Región o idioma probable por el prefijo del ISBN. */
export function isbnRegion(isbn: string | undefined): IsbnRegion {
  if (!isbn) return null
  const d = to13(isbn)
  const country = isbnCountry(isbn)
  if (country) return country === 'ES' ? 'es-ES' : 'es-AM'
  if (isOtherSpanishIsbn(isbn)) return 'es-AM'
  if (/^978[01]|^9798/.test(d)) return 'en'
  if (/^9782/.test(d)) return 'fr'
  if (/^9783/.test(d)) return 'de'
  if (/^978(602|623|979)/.test(d)) return 'id'
  return 'other'
}

/** ISBN de España (978-84 y 979-13). */
export const isSpanishIsbn = (isbn: string | undefined) => isbnCountry(isbn) === 'ES'

// Sellos que publican en catalán, euskera o gallego con ISBN 978-84.
const CATALAN_PUBLISHERS =
  /\b(columna|labutxaca|la butxaca|edicions 62|empuries|proa|grup 62|rosa dels vents|angle editorial|bromera|edicions de 1984|l ?altra|amsterdam llibres|club editor|viena edicions|males herbes|ara llibres|cruilla|la galera|estrella polar|comanegra|raig verd|periscopi|quaderns crema|edicions b catala|cossetania|barcanova|tres i quatre|eumo|pages editors|enciclopedia catalana|la magrana|alrevés catala|fanbooks|univers llibres|edicions del cec|llibres del delicte|editorial empuries|edicions la campana)\b/
const BASQUE_PUBLISHERS =
  /\b(elkar|erein|txalaparta|susa|alberdania|ibaizabal|igela|denonartean|elkarlanean|gaumin|harriet|ttarttalo|zubia|pamiela euskaraz)\b/
const GALICIAN_PUBLISHERS =
  /\b(xerais|galaxia|rinoceronte|hugin e munin|sotelo blanco|edicions xerais|faktoria k|urco editora|cuarto de inverno|baia edicions|embora|ir indo|kalandraka galego|editorial galaxia|alvarellos)\b/

const CATALAN_WORDS =
  / (els|amb|dels|pel|pels|pero|quan|tambe|aquest|aquesta|nit|llibre|historia d|mai|llum|ciutat|nostra|vostra|seva|cap a|fins|sobre els|de la nit|l [a-z]|d [a-z])/
// Solo palabras que el castellano no tiene («da», «dos», «das» sí existen en castellano).
const BASQUE_WORDS = / (eta|bat|ez|dira|baina|ere|gabe|nire|zure|beti|gaua|ipuin|liburua|etxea)( |$)|[a-z](aren|arekin|etik|tzen|tzeko) /
const GALICIAN_WORDS = / (unha|unhas|coa|coas|cos|ao|aos|nunca mais|xente|noite|lingua|seu|sua|tamen|mais|cando|onde|moito|moita)( |$)/

/** Idioma deducido del título y la editorial de una edición con ISBN español. */
export function regionalLanguage(e: EditionLike): 'cat' | 'baq' | 'glg' | null {
  const pub = normalize((e.publishers ?? []).join(' '))
  if (CATALAN_PUBLISHERS.test(pub)) return 'cat'
  if (BASQUE_PUBLISHERS.test(pub)) return 'baq'
  if (GALICIAN_PUBLISHERS.test(pub)) return 'glg'
  const raw = `${e.title ?? ''} ${e.subtitle ?? ''}`
  // normalize() convierte «l'home» en «l home»: CATALAN_WORDS lo reconoce.
  const text = ` ${normalize(raw)} `
  // Letras que el castellano no usa: ç y l·l (catalán).
  if (/[çÇ]|l·l/.test(raw)) return 'cat'
  // El léxico solo cuenta si no hay palabras inequívocamente castellanas
  // («Las aventuras de D'Artagnan» no es catalán).
  if (/ (el|los|las|del|y|con|para|por) /.test(text)) return null
  if (/\b[ld]'[aeiouh]/i.test(raw) && !/ (la|de) /.test(text)) return 'cat'
  if (BASQUE_WORDS.test(text) && !/ (la|de|en) /.test(text)) return 'baq'
  if (CATALAN_WORDS.test(text)) return 'cat'
  if (GALICIAN_WORDS.test(text)) return 'glg'
  return null
}

const OL_LANG: Record<string, LangCode> = { eus: 'baq', fra: 'fre', deu: 'ger' }

/** Idioma de una edición: el marcado por Open Library o, si falta, el deducido. */
export function editionLanguage(e: EditionLike): LangCode | undefined {
  const marked = (e.languages ?? []).map((l) => l.key.replace('/languages/', ''))
  if (marked.length) return OL_LANG[marked[0]!] ?? marked[0]
  const isbn = isbnOf(e)
  const region = isbnRegion(isbn)
  if (region === 'es-ES') return regionalLanguage(e) ?? 'spa'
  if (region === 'es-AM') return 'spa'
  if (region === 'en') return 'eng'
  if (region === 'fr') return 'fre'
  if (region === 'de') return 'ger'
  if (region === 'id') return 'ind'
  const regional = regionalLanguage(e)
  if (regional) return regional
  const guess = guessTitleLanguage(e.title ?? '')
  return guess === 'es' ? 'spa' : guess === 'en' ? 'eng' : undefined
}

