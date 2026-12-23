/**
 * ¿Hay que completar (o volver a completar) un libro con Wikidata y la BNE?
 * Módulo pequeño a propósito: lo usa el arranque de la app sin cargar el
 * catálogo.
 */
import type { Book } from '../lib/model'

/**
 * Los completados antes de esta fecha se repasan una vez:
 *  - 22-12-2026: no se leían los nombres «multilingües» de Wikidata (la saga «Harry Potter»).
 *  - 23-12-2026: los países eran todas las nacionalidades de cada autor, con estados
 *    desaparecidos (un autor irlandés sumaba cinco); ahora, uno por autor: donde nació.
 */
export const ENRICH_FIX = Date.UTC(2026, 11, 24)

export function needsEnrichment(b: Book): boolean {
  if (b.deleted || !(b.workId || b.isbn) || b.match?.state === 'pending') return false
  return !b.enrichedAt || (b.enrichedAt < ENRICH_FIX && !!b.workId)
}
