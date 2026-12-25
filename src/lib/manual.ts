/**
 * Los datos que el usuario escribió él mismo (en «Editar» o en el alta a mano). Nada automático los
 * vuelve a escribir: ni completar el libro (la BNE), ni emparejarlo, ni unificar una saga, ni volver
 * a elegir la edición. Elegir la edición a mano (o la obra, en Revisar) sí los sustituye. La saga
 * tiene su propia marca (`seriesSource`).
 *
 * Cada dato tiene su marca, un campo aparte del libro (`manualTitle`, `manualPages`…: `true` o nada)
 * con su propio reloj: así dos dispositivos que escriben datos distintos no se pisan las marcas, y
 * quitar una también viaja. Este es el único sitio que sabe cómo se llaman.
 */
import type { Book } from './model'

export const MANUAL_FIELDS = ['title', 'authors', 'pages', 'publisher', 'year', 'isbn'] as const
export type ManualField = (typeof MANUAL_FIELDS)[number]

const MARKS = {
  title: 'manualTitle',
  authors: 'manualAuthors',
  pages: 'manualPages',
  publisher: 'manualPublisher',
  year: 'manualYear',
  isbn: 'manualIsbn',
} as const
export type ManualMark = (typeof MARKS)[ManualField]
export type ManualMarks = Partial<Record<ManualMark, true>>

export const markOf = (field: ManualField): ManualMark => MARKS[field]

/** Los datos de este libro escritos a mano. */
export const manualOf = (book: ManualMarks): ManualField[] => MANUAL_FIELDS.filter((f) => book[MARKS[f]] === true)

/** Las marcas de estos datos, para guardarlas (las demás no se tocan). */
export const marks = (fields: readonly ManualField[]): ManualMarks => Object.fromEntries(fields.map((f) => [MARKS[f], true]))

/** Para quitar las marcas de estos datos (por defecto, todas). */
export const noMarks = (fields: readonly ManualField[] = MANUAL_FIELDS): ManualMarks =>
  Object.fromEntries(fields.map((f) => [MARKS[f], undefined]))

/** Las marcas que trae un registro de fuera (una copia o la sincronización). */
export const readMarks = (v: Record<string, unknown>): ManualMarks => marks(MANUAL_FIELDS.filter((f) => v[MARKS[f]] === true))

type Values = Partial<Pick<Book, ManualField>>

/** Para comparar: sin las diferencias que no son un cambio (espacios, guiones del ISBN, vacío). */
function comparable(field: ManualField, v: Values): string {
  if (field === 'authors') return (v.authors ?? []).join(', ').trim()
  const value = v[field]
  if (value === undefined || value === null) return ''
  return field === 'isbn' ? String(value).replace(/[-\s]/g, '') : String(value).trim()
}

/** Los campos que cambian de `before` a `after` (lo que se escribió en el formulario). */
export const changedFields = (before: Values, after: Values): ManualField[] =>
  MANUAL_FIELDS.filter((f) => comparable(f, before) !== comparable(f, after))

/** Lo que una tarea automática puede escribir en este libro: sin sus campos escritos a mano. */
export function withoutManual<T extends Partial<Book>>(book: ManualMarks, patch: T): T {
  const typed = manualOf(book)
  if (!typed.length) return patch
  const out = { ...patch }
  for (const f of typed) delete out[f]
  return out
}
