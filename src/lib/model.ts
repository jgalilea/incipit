/**
 * Modelo de datos de Incipit 2.0.
 *
 * Todo lo que es del usuario (libros, lecturas, ajustes) lleva un UUID,
 * `updatedAt` y una marca de borrado (`deleted`), para poder sincronizarlo en
 * la fase 3 con «gana el último cambio de cada registro». Nada se borra de
 * verdad: se marca, y así el borrado también viaja a los otros dispositivos.
 *
 * Las obras y ediciones son caché del catálogo (Open Library): se pueden
 * volver a pedir, así que no se sincronizan.
 */
import type { CountryId } from './countries'
import type { GenreId } from './genres'
import type { ManualMarks } from './manual'

export type Status = 'reading' | 'toRead' | 'read' | 'abandoned'
export const STATUSES: readonly Status[] = ['reading', 'toRead', 'read', 'abandoned']

export type ReadingResult = 'ongoing' | 'finished' | 'abandoned'
export type ProgressUnit = 'percent' | 'pages'

/** Fecha sin hora, `AAAA-MM-DD`. Las lecturas no necesitan más precisión. */
export type IsoDate = string

export interface Syncable {
  id: string
  /** Milisegundos desde 1970. Lo pone el repositorio en cada escritura. */
  updatedAt: number
  /** 1 = borrado (número y no booleano para poder indexarlo en IndexedDB). */
  deleted: 0 | 1
  /**
   * Fase 3: cuándo cambió cada campo por última vez (gana el último cambio de
   * cada campo al sincronizar). Lo pone src/sync/clocks.ts en cada escritura.
   */
  clocks?: Record<string, number>
  /** 1 = pendiente de subir al servidor. Es solo de este dispositivo: no viaja. */
  dirty?: 0 | 1
}

export type BookSource = 'search' | 'manual' | 'goodreads' | 'v1'

export type MatchConfidence = 'high' | 'medium' | 'low'

/** Estado del emparejamiento con el catálogo de un libro importado. */
export interface MatchInfo {
  state: 'pending' | 'matched' | 'notFound' | 'error'
  confidence?: MatchConfidence
  /** Cómo se encontró la obra: por ISBN o por búsqueda de título y autor. */
  via?: 'isbn' | 'search' | 'known'
  /** El usuario ya lo revisó (o lo eligió a mano): no vuelve a «Revisar». */
  reviewed?: boolean
  attempts?: number
  /** Título y autor tal como venían de Goodreads (para revisar el emparejamiento). */
  sourceTitle?: string
  sourceAuthor?: string
}

/**
 * Géneros de un libro (fase 4). Un solo campo, para que la lista y su origen se fundan juntos al
 * sincronizar. Los puestos a mano no los cambia nada automático. Con `auto` y sin ids: se buscó y
 * no salió ninguno (si el campo falta, no se ha buscado).
 */
export interface BookGenres {
  /** Hasta tres; el primero es el principal. */
  ids: GenreId[]
  source: 'auto' | 'manual'
}

/** Las marcas `manualTitle`, `manualPages`… (lo escrito a mano) están en src/lib/manual.ts. */
export interface Book extends Syncable, ManualMarks {
  /** Obra de Open Library (`OL123W`), si se ha encontrado. */
  workId?: string
  /** Edición que se muestra (`OL123M`). */
  editionId?: string
  /** Si el usuario eligió la edición a mano, la app nunca la vuelve a cambiar. */
  editionPinned: boolean
  /** Idioma en que se leyó: español por defecto; «original» si no hay traducción o así se quiso. */
  language: 'es' | 'original'

  // Copia de los datos para mostrar sin red. Se rellenan con la edición
  // principal, o con los de Goodreads o el alta manual si no hay catálogo.
  title: string
  authors: string[]
  series?: string
  seriesIndex?: string
  pages?: number
  /** Id de portada de Open Library (`covers.openlibrary.org/b/id/<id>-M.jpg`). */
  coverId?: number
  isbn?: string
  publisher?: string
  /** Año de la edición. */
  year?: number
  /** Año de la primera publicación de la obra. */
  originalYear?: number

  status: Status
  /** Puntuación interna 1-10; 0 = sin puntuar. */
  rating: number
  /** Notas privadas del usuario. */
  notes: string
  /** Reseña y notas privadas traídas de Goodreads, separadas de las propias. */
  imported?: { review?: string; privateNotes?: string }
  /** Unidad del progreso de este libro; null = la de Ajustes. */
  progressUnit: ProgressUnit | null
  /** Cuándo entró en la biblioteca. */
  addedAt: IsoDate

  source: BookSource
  /** Ids de Goodreads (varios si se fundieron entradas de la misma obra). Reimportar no duplica. */
  goodreadsIds?: string[]
  /** Formato en Goodreads (sirve para saber si era un ebook). */
  goodreadsFormat?: string
  match?: MatchInfo
  /** Cómic o manga detectado al importar. */
  isComic?: boolean
  /** De dónde sale la saga: la que escribe el usuario no la cambia nadie. */
  seriesSource?: 'goodreads' | 'wikidata' | 'openlibrary' | 'manual'
  genres?: BookGenres
  /** Países de los autores, en español (Wikidata): los usa el resumen anual. */
  countries?: string[]
  /** Cuándo se completó con Wikidata y la BNE (si falta, está pendiente). */
  enrichedAt?: number
  /** El usuario dio por buenos sus datos aunque falte algo (páginas, portada): no se le vuelve a avisar. */
  dataReviewed?: boolean
}

/** Una anotación de progreso: por dónde ibas tal día (0-1 del libro). */
export interface ProgressMark {
  date: IsoDate
  fraction: number
}

/** Cada vez que se lee un libro. */
export interface Reading extends Syncable {
  bookId: string
  start: IsoDate | null
  /** null en la lectura en curso, y también en las terminadas de fecha desconocida (importadas). */
  end: IsoDate | null
  /** La lectura abierta es la de resultado 'ongoing' (solo puede haber una). */
  result: ReadingResult
  /** Historial de progreso (una marca por día como mucho). La última es la actual. */
  progress: ProgressMark[]
}

export type Theme = 'auto' | 'light' | 'dark'

export type AccentId = 'blue' | 'red' | 'orange' | 'yellow' | 'green' | 'violet' | 'pink' | 'black'

export interface Settings extends Syncable {
  accent: AccentId
  theme: Theme
  defaultUnit: ProgressUnit
  /**
   * País preferido de las ediciones. No es `editionCountry` (la versión anterior lo guardaba siempre
   * como «ES» y pisaría el de otro dispositivo), que ya no se usa.
   */
  country: CountryId
}

export const SETTINGS_ID = 'settings'

export const DEFAULT_SETTINGS: Settings = {
  id: SETTINGS_ID,
  updatedAt: 0,
  deleted: 0,
  accent: 'blue',
  theme: 'auto',
  defaultUnit: 'percent',
  country: 'ES',
}

/* --------------------------------------------------- caché del catálogo */

export interface Work {
  /** `OL123W` */
  id: string
  title: string
  authors: string[]
  authorKeys: string[]
  firstPublishYear?: number
  description?: string
  subjects?: string[]
  fetchedAt: number
  /** Datos de Wikidata (ver src/catalog/wikidata.ts). */
  wikidataId?: string
  titleEs?: string
  /** Título del artículo de la Wikipedia en español: de ahí sale la sinopsis en español. */
  wikipediaEs?: string
  /** La sinopsis traducida, con el original del que salió (solo en este dispositivo). */
  translation?: { of: string; text: string; partial?: boolean }
}

export interface Edition {
  /** `OL123M` */
  id: string
  workId: string
  title: string
  subtitle?: string
  publisher?: string
  year?: number
  isbn13?: string
  isbn10?: string
  pages?: number
  coverId?: number
  /** Código de Open Library (`spa`, `eng`, `cat`…) o deducido. */
  language?: string
  format?: string
  editionName?: string
}

/** Resultado de comprobar una portada: si existe y tiene proporción de portada. */
export interface CoverCheck {
  coverId: number
  ok: boolean
  width?: number
  height?: number
  checkedAt: number
}

/** Respuestas de Open Library guardadas (la importación es lenta y reanudable). */
export interface HttpCacheEntry {
  url: string
  body: unknown
  fetchedAt: number
}
