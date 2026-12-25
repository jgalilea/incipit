/**
 * ¿Hay que completar (o volver a completar) un libro con Wikidata y la BNE?
 * Módulo pequeño a propósito: lo usa el arranque de la app sin cargar el
 * catálogo.
 */
import type { Book } from '../lib/model'
import { isLatinName } from '../lib/names'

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

/**
 * Los completados antes de este momento con algún autor en otro alfabeto se repasan una
 * vez para romanizarlo (23-12-2026, decidido con el usuario). Solo esos, no toda la
 * biblioteca. Como ENRICH_FIX, nunca en el futuro.
 */
export const AUTHORS_FIX = Date.UTC(2026, 11, 23, 20, 50)

/**
 * ¿Hay que buscarle géneros al completarlo? Solo en los que aún no se han completado nunca (o han
 * cambiado de obra o edición): sin pasada por los que ya lo estaban (decidido con el usuario el
 * 25-12-2026), y nunca en los que los tienen puestos a mano.
 */
export const wantsGenres = (b: Book): boolean => !b.enrichedAt && b.genres?.source !== 'manual'

export function needsEnrichment(b: Book): boolean {
  if (b.deleted || !(b.workId || b.isbn) || b.match?.state === 'pending') return false
  if (!b.enrichedAt) return true
  if (!b.workId) return false
  return b.enrichedAt < ENRICH_FIX || (b.enrichedAt < AUTHORS_FIX && b.authors.some((a) => !isLatinName(a)))
}
