/**
 * Los campos de un libro que van juntos: cuando el usuario los decide, reciben todos el mismo reloj,
 * cambien o no de valor (src/sync/clocks.ts, `byUser`). Así confirmar un dato que ya estaba, o dejar
 * uno vacío, también gana a lo automático de otro dispositivo.
 */
import { MANUAL_FIELDS, markOf, type ManualField } from './manual'
import type { Book } from './model'

/** Un dato y su marca de escrito a mano. */
export const pairOf = (field: ManualField): string[] => [field, markOf(field)]

export const SERIES_GROUP: string[] = ['series', 'seriesIndex', 'seriesSource']

/** Los datos que son de la edición (el autor no: es de la obra). */
export const EDITION_FIELDS = ['title', 'pages', 'publisher', 'year', 'isbn'] as const satisfies readonly ManualField[]

/** Elegir una edición. */
export const EDITION_GROUP: string[] = ['editionPinned', 'editionId', 'coverId', ...EDITION_FIELDS.flatMap(pairOf)]

/** Elegir la obra (o volver a la edición automática): también los autores. */
export const WORK_GROUP: string[] = [...EDITION_GROUP, ...pairOf('authors')]

/** Lo que el usuario confirma al guardar estos cambios, además de lo que cambie. */
export function confirmedBy(patch: Partial<Book>): string[] {
  const out = MANUAL_FIELDS.filter((f) => patch[markOf(f)] === true).flatMap(pairOf)
  if (patch.seriesSource === 'manual') out.push(...SERIES_GROUP)
  if (patch.editionPinned === true) out.push(...EDITION_GROUP)
  if (patch.genres) out.push('genres')
  return [...new Set(out)]
}
