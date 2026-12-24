/**
 * Nombres de autor en alfabeto latino (decidido con el usuario el 23-12-2026).
 * Open Library da a muchos autores en su alfabeto, tanto en la búsqueda como en
 * su ficha («Фёдор Достоевский», «村上春樹»), y así llegaban a Buscar y a los
 * libros (también al emparejar una importación de Goodreads, que los traía bien).
 * Se romanizan sin traducir: el nombre de Wikidata (multilingüe o inglés) o, si no
 * lo tiene, el «nombre personal» de su ficha. Los que ya están en alfabeto latino
 * no se tocan.
 */
import { isLatinName } from '../lib/names'
import { getAuthor, getWork, idOf, type FetchOptions, type OLAuthor } from './openLibrary'
import { latinAuthorNames } from './wikidata'

/** «Murakami, Haruki» → «Haruki Murakami». */
const unflip = (s: string) => {
  const parts = s.split(',')
  return parts.length === 2 ? `${parts[1]!.trim()} ${parts[0]!.trim()}` : s.trim()
}

export interface AuthorEntry {
  name: string
  /** Su clave de Open Library (`/authors/OL…A` u `OL…A`). */
  key?: string
  /** Su ficha de Open Library, si ya se tiene. */
  doc?: OLAuthor | null
}

/**
 * Los nombres, en alfabeto latino siempre que se pueda (una consulta a Wikidata, y solo si hace falta).
 * Con `strict`, si Wikidata falla y alguno se queda sin romanizar, error (completar un libro lo deja
 * pendiente para otra vez, en vez de darlo por completado con el nombre en cirílico).
 */
export async function romanize(entries: AuthorEntry[], opts: FetchOptions & { strict?: boolean } = {}): Promise<string[]> {
  const need = entries.filter((e) => !isLatinName(e.name) && e.key)
  let failure: unknown = null
  const byKey = need.length
    ? await latinAuthorNames(
        need.map((e) => idOf(e.key!)),
        opts,
      ).catch((e: unknown) => {
        failure = e
        return new Map<string, string>()
      })
    : new Map<string, string>()
  const names = entries.map((e) => {
    if (isLatinName(e.name)) return e.name
    const found = e.key ? byKey.get(idOf(e.key)) : undefined
    if (found) return found
    const personal = e.doc?.personal_name
    return personal && isLatinName(personal) ? unflip(personal) : e.name
  })
  if (failure && opts.strict && names.some((n) => !isLatinName(n))) throw failure
  return names
}

/**
 * Los autores de una obra de Open Library, con sus nombres en su alfabeto (el de
 * su ficha y los otros que tenga en otro alfabeto) y el romanizado.
 */
export async function latinAuthorsOfWork(workId: string, opts: FetchOptions = {}): Promise<{ native: string[]; latin: string }[]> {
  const o = { persist: true, ...opts }
  const work = await getWork(workId, o)
  const keys = (work?.authors ?? [])
    .map((a) => a.author?.key)
    .filter((k): k is string => !!k)
    .slice(0, 3)
  const docs = await Promise.all(keys.map((k) => getAuthor(k, o).catch(() => null)))
  const entries = keys.map((key, i) => ({ key, doc: docs[i], name: docs[i]?.name ?? '' })).filter((e) => e.name)
  const latin = await romanize(entries, { ...o, strict: true })
  return entries.map((e, i) => ({
    native: [e.name, ...(e.doc?.alternate_names ?? [])].filter((n) => !isLatinName(n)),
    latin: latin[i]!,
  }))
}

/**
 * Los autores de un libro, con los que no están en alfabeto latino romanizados según los de su obra:
 * por el nombre (también los alternativos); por la posición, solo si hay un autor a cada lado (si no,
 * podía ponerle a una autora el nombre de otro).
 */
export function romanizeWith(authors: string[], work: { native: string[]; latin: string }[]): string[] {
  return authors.map((name) => {
    if (isLatinName(name)) return name
    const same = work.find((w) => w.native.includes(name)) ?? (authors.length === 1 && work.length === 1 ? work[0] : undefined)
    return same && isLatinName(same.latin) ? same.latin : name
  })
}

/**
 * Los autores al emparejar con el catálogo: los de Open Library, salvo que cambien unos en alfabeto
 * latino por otros que no lo están (si no se pudieron romanizar): entonces se quedan los que había
 * (los de Goodreads venían bien escritos).
 */
export function catalogAuthors(current: string[], fromCatalog: string[]): string[] {
  if (!fromCatalog.length) return current
  if (current.length && current.every(isLatinName) && fromCatalog.some((n) => !isLatinName(n))) return current
  return fromCatalog
}
