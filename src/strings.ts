/**
 * Textos de la interfaz, en un solo sitio por si algún día se traduce.
 * Solo los textos fijos; los que llevan cifras son funciones.
 */
import type { ReadingResult, Status } from './lib/model'

export const STATUS_LABEL: Record<Status, string> = {
  reading: 'Leyendo',
  toRead: 'Pendiente',
  read: 'Leído',
  abandoned: 'Abandonado',
}

export const STATUS_PLURAL: Record<Status, string> = {
  reading: 'Leyendo',
  toRead: 'Pendientes',
  read: 'Leídos',
  abandoned: 'Abandonados',
}

export const RESULT_LABEL: Record<ReadingResult, string> = {
  ongoing: 'En curso',
  finished: 'Terminada',
  abandoned: 'Abandonada',
}

const n = (x: number) => x.toLocaleString('es-ES')
const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`

export const t = {
  app: 'Incipit',
  tabs: { library: 'Biblioteca', search: 'Buscar', summary: 'Resumen' },
  back: (to: string) => `← ${to}`,
  undo: 'Deshacer',
  done: 'Listo',
  close: 'Cerrar',
  cancel: 'Cancelar',
  save: 'Guardar',
  update: { ready: 'Hay una versión nueva de Incipit', reload: 'Actualizar' },

  library: {
    reading: 'Leyendo ahora',
    shelves: 'Estantes',
    readIn: (year: number) => `Leídos en ${year}`,
    notReading: 'No estás leyendo nada ahora mismo.',
    noneThisYear: 'Aún no has terminado ningún libro este año.',
    empty: 'Tu biblioteca está vacía. Busca un libro o importa tu biblioteca de Goodreads.',
    searchCta: 'Buscar un libro',
    importCta: 'Importar de Goodreads',
    search: 'Buscar',
    settings: 'Ajustes',
    since: (d: string) => `Desde ${d}`,
    pageOf: (p: number, total: number) => `Pág. ${n(p)} de ${n(total)}`,
    noteProgress: 'Anotar por dónde vas',
    editProgress: (pct: number) => `Actualizar por dónde vas (${pct} %)`,
    whereAreYou: 'Por dónde vas',
    back: 'retroceder',
    forward: 'avanzar',
    percent: 'Porcentaje',
    page: 'Página',
    unit: 'Unidad',
    finishedIt: 'Lo terminé',
    finished: 'Terminado',
    finishedAsk: 'Ya está en Leídos. ¿Qué te ha parecido?',
    finishedDone: 'Hecho',
    sliderText: (pct: number, page?: number, pages?: number) =>
      page !== undefined && pages ? `${pct} %, página ${page} de ${pages}` : `${pct} %`,
    importing: (done: number, total: number) => `Buscando tus libros en el catálogo: ${n(done)} de ${n(total)}`,
    enriching: (left: number) => `Completando ${n(left)} libros con Wikidata (sagas, países…). Va despacio a propósito, para no saturarla.`,
  },

  shelf: {
    filter: 'Filtrar',
    filterPlaceholder: 'Título, autor o saga',
    sort: 'Ordenar',
    sorts: { added: 'Fecha', title: 'Título', author: 'Autor', series: 'Saga', rating: 'Nota' } as const,
    showGrid: 'Ver en cuadrícula',
    showList: 'Ver en lista',
    empty: 'No hay libros en este estante.',
    noMatches: 'Ningún libro coincide con el filtro.',
    count: (x: number) => plural(x, 'libro', 'libros'),
  },

  book: {
    edit: 'Editar',
    author: 'Autor',
    series: 'Saga',
    edition: 'Edición',
    pages: 'Páginas',
    status: 'Estado',
    rating: 'Puntuación',
    ratingHint: 'arrastra · × para quitarla',
    removeRating: 'Quitar la puntuación',
    yourRating: 'Tu puntuación',
    readings: 'Lecturas',
    notReadYet: 'Aún no lo has leído.',
    reread: '+ Releer',
    startReading: '+ Empezar a leer',
    start: 'Inicio',
    end: 'Fin',
    endOpen: 'Fin (vacío = en curso)',
    deleteReading: 'Eliminar lectura',
    today: 'hoy',
    unknown: '¿?',
    notes: 'Notas',
    private: 'privadas',
    notesPlaceholder: 'Lo que quieras recordar de este libro. Solo lo ves tú.',
    importedReview: 'Reseña importada de Goodreads',
    importedNotes: 'Notas privadas importadas de Goodreads',
    synopsis: 'Sinopsis',
    noSynopsis: 'Sin sinopsis en el catálogo.',
    loadingSynopsis: 'Cargando la sinopsis…',
    source: (s: string) => `Fuente: ${s}`,
    showOlSynopsis: 'Ver la sinopsis de Open Library',
    hideOlSynopsis: 'Ocultar la sinopsis de Open Library',
    inSeries: 'Saga',
    otherInSeries: 'Otros libros de la saga',
    seriesLine: (name: string, index?: string) => (index ? `${name} · ${index}` : name),
    changeEdition: 'Cambiar edición',
    pinned: 'Edición elegida por ti',
    notFound: 'Este libro no está en la biblioteca.',
    deleteBook: 'Eliminar libro',
    remove: 'Quitar de la biblioteca',
    days: (d: number) => `${d} d`,
  },

  edit: {
    title: 'Editar libro',
    newTitle: 'Añadir a mano',
    fieldTitle: 'Título',
    fieldAuthors: 'Autor (si son varios, sepáralos con comas)',
    fieldSeries: 'Saga',
    fieldSeriesIndex: 'Número',
    fieldPages: 'Páginas',
    fieldYear: 'Año de la edición',
    fieldPublisher: 'Editorial',
    fieldIsbn: 'ISBN',
    required: 'Falta el título.',
  },

  /** La marca de la Biblioteca; el resto de la sincronización, en syncStrings.ts. */
  sync: {
    mark: { synced: 'Sincronizado', syncing: 'Sincronizando', offline: 'Sin conexión', lost: 'Desvinculado', error: 'Sin sincronizar' } as const,
    markSkipped: (n: number) => (n === 1 ? '1 sin sincronizar' : `${n} sin sincronizar`),
  },

  summary: {
    title: 'Resumen',
    provisional: 'El resumen anual completo, con la imagen para compartir, llega en la próxima fase.',
    books: 'Libros leídos',
    pages: 'Páginas',
    average: 'Nota media',
    rereads: 'Relecturas',
  },

  closeLabels: { detail: 'Cerrar el detalle', editions: 'Cerrar la lista de ediciones' },

  /** Cómo se lee cada sentido de un orden: [ascendente, descendente]. */
  sortSays: {
    date: ['de más antiguo a más reciente', 'de más reciente a más antiguo'],
    alpha: ['de la A a la Z', 'de la Z a la A'],
    series: ['del primer tomo al último', 'del último tomo al primero'],
    rating: ['de menor a mayor nota', 'de mayor a menor nota'],
  } as const,

  check: {
    title: 'Por revisar',
    doubtful: (n: number) => plural(n, 'dudoso', 'dudosos'),
    incomplete: (n: number) => `${n} con datos incompletos`,
    tagDoubtful: 'Dudoso',
    tagIncomplete: 'Faltan datos',
    missing: { pages: 'las páginas', cover: 'la portada' } as const,
    missingLine: (fields: string[]) => `Faltan ${fields.join(' y ')}.`,
    doubtfulLine: 'La importación no está segura de que sea este libro.',
    fromGoodreads: (t: string) => `En Goodreads: «${t}».`,
    ok: 'Está bien',
    review: 'Revisar',
    edit: 'Editar',
    changeEdition: 'Cambiar edición',
    keep: 'Dejarlo así',
    section: 'Datos incompletos',
  },

  toast: {
    added: (title: string, s: string) => `«${title}» añadido a ${s}`,
    addFailed: 'No se ha podido añadir el libro. Inténtalo de nuevo.',
    progressSaved: 'Progreso guardado',
  },
}

export type Strings = typeof t
