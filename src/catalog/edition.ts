/**
 * Edición principal: la que se muestra de cada obra, elegida automáticamente
 * con las reglas de decisiones.md, por orden:
 *   1. En el idioma en que se leyó (por defecto, español).
 *   2. Del país elegido en Ajustes (España si no se ha elegido otro).
 *   3. En papel, no ebook ni audio.
 *   4. La edición normal: se penalizan las ilustradas, gráficas, bilingües,
 *      estuches y packs, y las autoediciones de Amazon (CreateSpace,
 *      «Independently published»), de dudosa legalidad.
 *   5. Con portada válida.
 *   6. Con ISBN-13 y número de páginas.
 */
import type { Edition } from '../lib/model'
import { isbnCountry, type CountryId } from '../lib/countries'
import { editionLanguage, isbnOf, type LangCode } from './language'
import { idOf, type OLEdition } from './openLibrary'
import { cleanTitle, normalize, similarity, yearIn } from './text'

const SPECIAL =
  /ilustrad|illustrat|gr[aá]fic|graphic|c[oó]mic|biling|\s\/\s|estuche|pack|box\s?set|cofre|colecci[oó]n|omnibus|edici[oó]n especial|aniversario|anniversary|tomos?\s*\d+\s*(a|al|y)\s*\d+|vol(umen)?\.?\s*\d+\s*-\s*\d+|trilog[ií]a completa|lectura f[aá]cil|adaptad|resumen|gu[ií]a de lectura/i
const DIGITAL = /ebook|e-book|kindle|electr[oó]nic|digital|audio|mp3|\bcd\b|epub/i
const SELF_PUBLISHED = /createspace|independently published|independent publishing|amazon digital|kindle direct|\bkdp\b|lulu\.com/i

export interface Candidate {
  edition: OLEdition
  score: number
  /** Motivos de penalización, para depurar y para la revisión. */
  flags: string[]
  language?: LangCode
}

export function scoreEdition(
  e: OLEdition,
  commonTitle: string | null,
  country: CountryId = 'ES',
): Omit<Candidate, 'edition' | 'language'> {
  const flags: string[] = []
  let score = 0
  const isbn = isbnOf(e)
  if (isbnCountry(isbn) === country || (country === 'ES' && /^84/.test(isbn))) score += 3
  else flags.push(country === 'ES' ? 'fuera de España' : 'de otro país')
  if ((e.covers?.[0] ?? 0) > 0) score += 3
  else flags.push('sin portada')
  if (e.isbn_13?.length) score += 2
  if (e.number_of_pages) score += 1
  if (DIGITAL.test(e.physical_format ?? '')) {
    score -= 3
    flags.push('digital')
  } else score += 1
  const text = `${e.title ?? ''} ${e.subtitle ?? ''} ${e.edition_name ?? ''}`
  if (SPECIAL.test(text)) {
    score -= 4
    flags.push('especial')
  }
  if (SELF_PUBLISHED.test((e.publishers ?? []).join(' '))) {
    score -= 5
    flags.push('autoedición')
  }
  // Con el título limpio, como se contó al elegir el canónico (si no, «… (Spanish Edition)» no sumaba).
  if (commonTitle && similarity(cleanTitle(e.title ?? ''), commonTitle) >= 0.99) score += 2
  if ((yearIn(e.publish_date) ?? 0) >= 2010) score += 1
  return { score, flags }
}

/** El título más repetido entre las ediciones: el «canónico» en ese idioma. */
export function mostCommonTitle(editions: OLEdition[]): string | null {
  const count = new Map<string, [number, string]>()
  for (const e of editions) {
    const k = normalize(cleanTitle(e.title ?? ''))
    if (k) count.set(k, [(count.get(k)?.[0] ?? 0) + 1, cleanTitle(e.title!)])
  }
  return [...count.values()].sort((a, b) => b[0] - a[0])[0]?.[1] ?? null
}

/** Ediciones del idioma pedido, de la mejor a la peor. */
export function rankEditions(editions: OLEdition[], language: LangCode = 'spa', country: CountryId = 'ES'): Candidate[] {
  const inLanguage = editions.map((edition) => ({ edition, language: editionLanguage(edition) })).filter((x) => x.language === language)
  const common = mostCommonTitle(inLanguage.map((x) => x.edition))
  return inLanguage
    .map((x) => ({ ...x, ...scoreEdition(x.edition, common, country) }))
    .sort((a, b) => b.score - a.score || (yearIn(b.edition.publish_date) ?? 0) - (yearIn(a.edition.publish_date) ?? 0))
}

/** Cuántas candidatas se comprueban a la vez: la que toca y la siguiente. */
const COVER_PAIR = 2
const COVER_CANDIDATES = 6

/**
 * La edición principal. Antes de darla por buena se comprueba la portada de
 * las mejores candidatas (que exista y tenga forma de portada): si no vale,
 * pierde los puntos de portada y se reordena.
 */
export async function pickMainEdition(
  editions: OLEdition[],
  language: LangCode,
  checkCover: (id: number) => Promise<boolean>,
  country: CountryId = 'ES',
): Promise<Candidate | undefined> {
  const ranked = rankEditions(editions, language, country)
  const limit = Math.min(ranked.length, COVER_CANDIDATES)
  // Las portadas se piden por parejas (cada una tarda), pero se deciden de una en una y en orden: gana la
  // misma que comprobando en serie, y como mucho se comprueba una de más.
  const checks = new Map<number, Promise<boolean>>()
  const check = (i: number) => {
    const id = ranked[i]?.edition.covers?.[0]
    if (i >= limit || !id || id <= 0 || checks.has(id)) return
    const p = checkCover(id)
    // La de más puede fallar sin que nadie la espere.
    p.catch(() => undefined)
    checks.set(id, p)
  }
  for (let i = 0; i < limit; i++) {
    const c = ranked[i]!
    const id = c.edition.covers?.[0]
    if (i % COVER_PAIR === 0) {
      check(i)
      check(i + 1)
    }
    if (id && id > 0 && !(await checks.get(id))) {
      c.score -= 3
      c.flags.push('portada no válida')
      c.edition = { ...c.edition, covers: [] }
    }
    // Si la primera tiene portada válida, ya no hace falta seguir.
    const best = [...ranked].sort((a, b) => b.score - a.score)[0]!
    if (best === c && (c.edition.covers?.[0] ?? 0) > 0) break
  }
  return ranked.sort((a, b) => b.score - a.score)[0]
}

/**
 * Idioma original de la obra, para quien prefiere leer la saga en su idioma:
 * el más frecuente entre las ediciones que no están en español, desempatando
 * por la edición más antigua.
 */
export function originalLanguage(editions: OLEdition[]): LangCode | undefined {
  const stats = new Map<LangCode, { n: number; first: number }>()
  for (const e of editions) {
    const lang = editionLanguage(e)
    if (!lang || lang === 'spa') continue
    const year = yearIn(e.publish_date) ?? 9999
    const s = stats.get(lang) ?? { n: 0, first: 9999 }
    stats.set(lang, { n: s.n + 1, first: Math.min(s.first, year) })
  }
  return [...stats.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first - b[1].first)[0]?.[0]
}

/**
 * El idioma en que se escribió la obra: el de su primera edición (a igual año,
 * el más repetido). A diferencia de `originalLanguage`, cuenta el español:
 * cuando se pide «original» para «Pedro Páramo», el original es el español
 * (antes se elegía una traducción al inglés).
 */
export function writtenLanguage(editions: OLEdition[]): LangCode | undefined {
  const stats = new Map<LangCode, { n: number; first: number }>()
  for (const e of editions) {
    const lang = editionLanguage(e)
    if (!lang) continue
    const year = yearIn(e.publish_date) ?? 9999
    const s = stats.get(lang) ?? { n: 0, first: 9999 }
    stats.set(lang, { n: s.n + 1, first: Math.min(s.first, year) })
  }
  return [...stats.entries()].sort((a, b) => a[1].first - b[1].first || b[1].n - a[1].n)[0]?.[0]
}

/** De Open Library al modelo de la app. */
export function toEdition(e: OLEdition, workId: string): Edition {
  return {
    id: idOf(e.key),
    workId,
    title: cleanTitle(e.title ?? ''),
    subtitle: e.subtitle,
    publisher: e.publishers?.[0],
    year: yearIn(e.publish_date),
    isbn13: e.isbn_13?.[0],
    isbn10: e.isbn_10?.[0],
    pages: e.number_of_pages || undefined,
    coverId: (e.covers ?? []).find((c) => c > 0),
    language: editionLanguage(e),
    format: e.physical_format,
    editionName: e.edition_name,
  }
}

/**
 * Nombre de la editorial para comparar entre tomos de una saga. Si lleva el
 * sello entre paréntesis, manda el sello: «Penguin Random House (Nova)» → nova.
 */
export function publisherKey(name: string | undefined): string {
  const inner = (name ?? '').match(/\(([^)]+)\)/)?.[1]
  return (
    normalize(inner ?? name ?? '')
      .replace(/\b(editorial|ediciones|edicions|grupo|s ?a|s ?l|sa|sl|mexico|argentina|espana|publishing|group|inc|ltd)\b/g, ' ')
      .trim()
      .split(/\s+/)[0] ?? ''
  )
}
