import { useMemo } from 'react'
import { useBooks } from '../db/hooks'
import type { Book } from '../lib/model'

export interface ImportStats {
  total: number
  pending: number
  good: number
  review: number
  notFound: number
}

/** ¿Va a «Revisar»? Confianza media o baja, o no encontrado, y aún sin revisar. */
export function needsReview(b: Book): boolean {
  if (!b.match || b.match.reviewed || b.deleted) return false
  return b.match.state === 'notFound' || b.match.state === 'error' || (b.match.state === 'matched' && b.match.confidence !== 'high')
}

export type MissingField = 'pages' | 'cover'

/**
 * Lo que le falta a un libro: páginas, o portada si viene del catálogo (se
 * puede conseguir cambiando de edición). No cuenta mientras se empareja o se
 * completa con Wikidata y la BNE (aún puede llegar), ni si el usuario lo dio
 * por bueno.
 */
export function missingData(b: Book): MissingField[] {
  if (b.deleted || b.dataReviewed || b.match?.state === 'pending') return []
  if (!b.enrichedAt && (b.workId || b.isbn)) return []
  const out: MissingField[] = []
  if (!b.pages) out.push('pages')
  if (!b.coverId && b.workId) out.push('cover')
  return out
}

/** Los avisos de un libro: dudoso de la importación, datos incompletos, o nada. */
export function toCheck(b: Book): { doubtful: boolean; missing: MissingField[] } {
  return { doubtful: needsReview(b), missing: missingData(b) }
}

export function importStats(books: Book[]): ImportStats {
  const s: ImportStats = { total: 0, pending: 0, good: 0, review: 0, notFound: 0 }
  for (const b of books) {
    if (!b.match || b.deleted || b.source !== 'goodreads') continue
    s.total++
    if (b.match.state === 'pending') s.pending++
    else if (b.match.state === 'notFound' || b.match.state === 'error') s.notFound++
    else if (needsReview(b)) s.review++
    else s.good++
  }
  return s
}

/** Con los libros que ya tiene cargados la app (antes abría su propia consulta y leía la tabla entera en cada escritura). */
export function useImportStats(): ImportStats | undefined {
  const books = useBooks()
  return useMemo(() => (books ? importStats(books) : undefined), [books])
}
