import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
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

export function useImportStats(): ImportStats | undefined {
  return useLiveQuery(async () => importStats(await db.books.where('deleted').equals(0).toArray()), [])
}
