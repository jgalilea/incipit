/**
 * Emparejador: encuentra la obra de un libro en Open Library y su edición
 * principal. Portado de herramientas/importacion-goodreads/emparejar.cjs
 * (probado con una biblioteca real de 310 libros).
 *
 * 1. Obra: primero por ISBN; si no, por búsqueda de título y autor con
 *    lang=es, comparando con el título de la obra y con los de sus ediciones
 *    en español. El año original desempata.
 * 2. Autor: por apellido, también con sus nombres alternativos
 *    (Достоевский, 刘慈欣…). Si la obra no tiene autor y se llegó por ISBN,
 *    el ISBN basta.
 * 3. Edición principal en el idioma pedido (español por defecto; si la obra
 *    no tiene edición española, en su idioma original).
 * 4. Confianza: alta (ISBN o título exacto, y el autor coincide), media
 *    (título parecido) o baja (el autor no coincide).
 */
import type { CountryId } from '../lib/countries'
import type { MatchConfidence } from '../lib/model'
import { checkCover } from './covers'
import { originalLanguage, writtenLanguage, pickMainEdition, type Candidate } from './edition'
import type { LangCode } from './language'
import {
  getAuthor,
  getEditionByIsbn,
  getEditions,
  getWork,
  idOf,
  searchWorks,
  type FetchOptions,
  type OLEdition,
  type OLWork,
} from './openLibrary'
import { sameAuthor, similarity } from './text'
import { romanize } from './authors'

export interface MatchSeed {
  title: string
  author: string
  isbn?: string
  originalYear?: number
  seriesIndex?: string
  /** Obra ya conocida (libros de la v1, cambio de idioma): no hace falta buscarla. */
  workId?: string
  /** 'es' (por defecto) u 'original'. */
  language?: 'es' | 'original'
  /** País preferido de las ediciones (España si no se dice). */
  country?: CountryId
}

export interface MatchResult {
  found: true
  workId: string
  work: OLWork
  authors: string[]
  via: 'isbn' | 'search' | 'known'
  confidence: MatchConfidence
  /** Edición principal (undefined si la obra no tiene ediciones útiles). */
  main?: Candidate
  /** Idioma de la edición elegida. */
  language?: LangCode
  /** No hay edición en español y se eligió la del idioma original. */
  fellBackToOriginal: boolean
  editions: OLEdition[]
}

export type MatchOutcome = MatchResult | { found: false }

async function workByIsbn(isbn: string, opts: FetchOptions) {
  const ed = await getEditionByIsbn(isbn, opts)
  const key = ed?.works?.[0]?.key
  return key ? idOf(key) : null
}

async function workBySearch(seed: MatchSeed, opts: FetchOptions) {
  const { docs } = await searchWorks(`${seed.title} ${seed.author}`, { ...opts, limit: 8 })
  let best: { id: string; titleScore: number; authorOk: boolean; total: number } | null = null
  for (const d of docs) {
    const titleScore = Math.max(
      similarity(seed.title, d.title),
      ...(d.editions?.docs ?? []).map((e) => similarity(seed.title, e.title ?? '')),
    )
    const authorOk = sameAuthor(seed.author, d.author_name ?? [])
    const yearBonus = seed.originalYear && d.first_publish_year && Math.abs(seed.originalYear - d.first_publish_year) <= 1 ? 0.2 : 0
    const total = titleScore * 2 + (authorOk ? 1.5 : 0) + yearBonus + Math.min(d.edition_count ?? 0, 50) / 500
    if (!best || total > best.total) best = { id: idOf(d.key), titleScore, authorOk, total }
  }
  return best
}

export async function matchBook(seed: MatchSeed, opts: FetchOptions = {}): Promise<MatchOutcome> {
  const o = { persist: true, ...opts }
  let workId: string | null = seed.workId ?? null
  let via: MatchResult['via'] = seed.workId ? 'known' : 'isbn'
  let titleScore = 1
  if (!workId && seed.isbn) workId = await workByIsbn(seed.isbn, o)
  if (!workId) {
    const found = await workBySearch(seed, o)
    if (!found) return { found: false }
    workId = found.id
    via = 'search'
    titleScore = found.titleScore
  }

  const work = await getWork(workId, o)
  if (!work) return { found: false }

  const authorKeys = (work.authors ?? [])
    .map((a) => a.author?.key)
    .filter((k): k is string => !!k)
    .slice(0, 3)
  const authorDocsAll = await Promise.all(authorKeys.map((k) => getAuthor(k, o).catch(() => null)))
  const authorDocs = authorDocsAll.filter((a) => !!a)
  const names = authorDocs
    .flatMap((a) => [a.name, a.personal_name, a.fuller_name, ...(a.alternate_names ?? [])])
    .filter((n): n is string => !!n)
  const authorOk =
    via === 'known' ||
    sameAuthor(seed.author, names) ||
    sameAuthor(seed.author, [work.by_statement ?? '']) ||
    (via === 'isbn' && names.length === 0)

  const editions = await getEditions(workId, o)
  const wanted: LangCode = seed.language === 'original' ? (writtenLanguage(editions) ?? originalLanguage(editions) ?? 'eng') : 'spa'
  let main = await pickMainEdition(editions, wanted, checkCover, seed.country)
  let language: LangCode | undefined = main ? wanted : undefined
  let fellBackToOriginal = false
  if (!main && wanted === 'spa') {
    const original = originalLanguage(editions)
    if (original) {
      main = await pickMainEdition(editions, original, checkCover, seed.country)
      if (main) {
        language = original
        fellBackToOriginal = true
      }
    }
  }

  let confidence: MatchConfidence
  if (!authorOk) confidence = 'low'
  else if (via !== 'search') confidence = 'high'
  else confidence = titleScore >= 0.99 ? 'high' : titleScore >= 0.6 ? 'medium' : 'low'
  // Tomos de una saga: si el número no aparece en el título, puede ser otro tomo.
  const n = seed.seriesIndex?.split('.')[0]
  if (n && confidence === 'high' && via !== 'isbn' && !new RegExp(`\\b${n}\\b`).test(`${work.title} ${main?.edition.title ?? ''}`)) {
    confidence = 'medium'
  }

  return {
    found: true,
    workId,
    work,
    // En alfabeto latino: la ficha de Open Library trae a muchos en el suyo («Фёдор Достоевский»).
    authors: await romanize(
      authorKeys.map((key, i) => ({ key, doc: authorDocsAll[i], name: authorDocsAll[i]?.name ?? '' })).filter((e) => e.name),
      o,
    ),
    via,
    confidence,
    main,
    language,
    fellBackToOriginal,
    editions,
  }
}
