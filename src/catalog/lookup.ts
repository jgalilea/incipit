/**
 * Qué hacer con un ISBN escaneado (fase 4, criterio 1), por orden: si el libro ya está en la
 * biblioteca, a su ficha; si está en Open Library, a su ficha previa con esa edición; si no, al
 * alta con los datos de la BNE (solo ISBN de España); y si tampoco, al alta a mano con el ISBN.
 * Un fallo de la red no es «no está»: se lanza.
 */
import { db } from '../db/db'
import { bneByIsbn } from './bne'
import type { Candidate } from './edition'
import { isbn13to10, parseIsbn } from './isbn'
import { editionLanguage, isSpanishIsbn } from './language'
import { getAuthor, getEditionByIsbn, getWork, idOf, type FetchOptions, type OLEdition } from './openLibrary'
import { hitsByIds, type SearchHit } from './search'

export interface ScannedFields {
  title: string
  authors: string[]
  pages?: number
  publisher?: string
  year?: number
}

export type Lookup =
  | { kind: 'library'; bookId: string }
  | { kind: 'preview'; hit: SearchHit; edition: Candidate }
  | { kind: 'bne'; fields: ScannedFields }
  | { kind: 'manual' }

const live = () => db.books.where('deleted').equals(0).toArray()

/** El libro de la biblioteca con ese ISBN, escrito en 13 o en 10 cifras. */
async function inLibrary(isbn: string): Promise<string | undefined> {
  return (await live()).find((b) => b.isbn && parseIsbn(b.isbn) === isbn)?.id
}

async function hitOf(workId: string, edition: OLEdition, opts: FetchOptions): Promise<SearchHit> {
  const [hit] = await hitsByIds([workId], opts)
  if (hit) return hit
  // La búsqueda aún no tiene la obra: con su ficha y las de sus autores.
  const work = await getWork(workId, opts)
  const keys = (work?.authors ?? []).map((a) => a.author?.key).filter((k): k is string => !!k)
  const authors = await Promise.all(keys.slice(0, 3).map((k) => getAuthor(k, opts).catch(() => null)))
  return {
    workId,
    title: edition.title ?? work?.title ?? '',
    authors: authors.map((a) => a?.name).filter((n): n is string => !!n),
    editions: 1,
  }
}

export async function lookupIsbn(isbn: string, opts: FetchOptions = {}): Promise<Lookup> {
  const owned = await inLibrary(isbn)
  if (owned) return { kind: 'library', bookId: owned }

  const short = isbn13to10(isbn)
  const o = { retries: 1, ...opts }
  const edition = (await getEditionByIsbn(isbn, o)) ?? (short ? await getEditionByIsbn(short, o) : null)
  // Una edición suelta, sin obra, no sirve para la ficha: como si no estuviera.
  const key = edition?.works?.[0]?.key
  if (edition && key) {
    const workId = idOf(key)
    const same = (await live()).find((b) => b.workId === workId)
    if (same) return { kind: 'library', bookId: same.id }
    // Con el ISBN escaneado el primero: es el que se guarda.
    const scanned = { ...edition, isbn_13: [isbn, ...(edition.isbn_13 ?? []).filter((x) => x !== isbn)] }
    return {
      kind: 'preview',
      hit: await hitOf(workId, scanned, o),
      edition: { edition: scanned, score: 0, flags: [], language: editionLanguage(scanned) },
    }
  }

  if (isSpanishIsbn(isbn)) {
    const record = (await bneByIsbn(isbn, o)) ?? (short ? await bneByIsbn(short, o) : null)
    if (record) {
      const { title, author, pages, publisher, year } = record
      return { kind: 'bne', fields: { title, authors: author ? [author] : [], pages, publisher, year } }
    }
  }
  return { kind: 'manual' }
}
