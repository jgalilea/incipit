/**
 * ¿Hay que completar (o volver a completar) un libro con Wikidata y la BNE?
 * Módulo pequeño a propósito: lo usa el arranque de la app sin cargar el
 * catálogo.
 */
import type { Book } from '../lib/model'

/**
 * Los completados antes de este momento se repasan una vez:
 *  - 22-12-2026: no se leían los nombres «multilingües» de Wikidata (la saga «Harry Potter»).
 *  - 23-12-2026: los países eran todas las nacionalidades de cada autor, con estados
 *    desaparecidos (un autor irlandés sumaba cinco); ahora, uno por autor: donde nació.
 *
 * Tiene que ser el momento en que se publicó el arreglo, **nunca uno futuro**: estuvo
 * puesto el 24-12-2026 a las 00:00 UTC y, durante todo el 23, cada libro completado
 * seguía «pendiente», así que cada vez que se abría la app la cola repasaba la biblioteca
 * entera contra Wikidata (en un dispositivo recién vinculado, sin caché, cientos de
 * consultas) y las sagas de Buscar esperaban detrás. El arreglo de los países se publicó
 * el 23-12-2026 a las 10:40 UTC.
 */
export const ENRICH_FIX = Date.UTC(2026, 11, 23, 11, 0)

export function needsEnrichment(b: Book): boolean {
  if (b.deleted || !(b.workId || b.isbn) || b.match?.state === 'pending') return false
  return !b.enrichedAt || (b.enrichedAt < ENRICH_FIX && !!b.workId)
}
