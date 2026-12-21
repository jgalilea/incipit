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
  },

  shelf: {
    filter: 'Filtrar',
    filterPlaceholder: 'Título, autor o saga',
    sort: 'Ordenar',
    sorts: { added: 'Fecha', title: 'Título', author: 'Autor', series: 'Saga' } as const,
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
    changeEdition: 'Cambiar edición',
    pinned: 'Edición elegida por ti',
    notFound: 'Este libro no está en la biblioteca.',
    deleteBook: 'Eliminar libro',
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

  editions: {
    title: 'Cambiar edición',
    intro: 'La edición que se muestra en la ficha y en el resumen. Si eliges una, la app no la vuelve a cambiar.',
    loading: 'Buscando ediciones…',
    more: 'Ver más ediciones',
    current: 'Actual',
    choose: 'Elegir',
    automatic: 'Volver a la automática',
    none: 'No hay ediciones en el catálogo.',
  },

  search: {
    title: 'Buscar',
    label: 'Busca por título, autor o ISBN',
    placeholder: 'Título, autor o ISBN',
    searching: 'Buscando…',
    none: 'No se ha encontrado nada. Prueba con otras palabras o añádelo a mano.',
    offline: 'Sin conexión: buscar libros nuevos necesita internet. Tu biblioteca funciona igual.',
    error: 'Open Library no responde. Inténtalo de nuevo en unos segundos.',
    retry: 'Reintentar',
    addAs: 'Añadir como',
    adding: 'Añadiendo…',
    inLibrary: (s: string) => `En tu biblioteca · ${s}`,
    open: 'Abrir',
    manual: 'Añadir a mano',
    manualHint: '¿No lo encuentras? Puedes añadirlo a mano.',
    hint: 'El catálogo es Open Library, con preferencia por las ediciones en español.',
    editions: (x: number) => plural(x, 'edición', 'ediciones'),
    preview: {
      editionTitle: 'Título de la edición',
      firstPublished: 'Primera publicación',
      editions: 'Ediciones',
      loading: 'Buscando…',
      noSpanish: 'Sin edición en español',
    },
  },

  settings: {
    title: 'Ajustes',
    appearance: 'Apariencia',
    accent: 'Color de acento',
    theme: 'Tema',
    themes: { auto: 'Auto', light: 'Claro', dark: 'Oscuro' } as const,
    followsSystem: (dark: boolean) => `Sigue al sistema (ahora: ${dark ? 'oscuro' : 'claro'}).`,
    reading: 'Lectura',
    defaultUnit: 'Progreso por defecto',
    unitHint: 'Cada libro puede cambiarlo desde su propio editor de progreso.',
    country: 'Ediciones de',
    countryValue: 'España',
    countryHint: 'Se prefieren las ediciones publicadas en España (ISBN 978-84).',
    data: 'Tus datos',
    importGoodreads: 'Importar de Goodreads',
    importBackup: 'Importar copia',
    importBackupHint: 'JSON de Incipit (también de la versión 1)',
    exportBackup: 'Exportar copia',
    exportJson: 'Copia completa (JSON)',
    exportCsv: 'Hoja de cálculo (CSV)',
    review: 'Revisar la importación',
    about: 'Incipit',
    feedback: 'Sugerencias y errores',
    version: (v: string) => `Incipit ${v} · Sin anuncios y sin red social.`,
    privacy: 'Tus datos se guardan solo en este dispositivo. Al catálogo (Open Library) solo se envían títulos, autores e ISBN.',
  },

  summary: {
    title: 'Resumen',
    provisional: 'El resumen anual completo, con la imagen para compartir, llega en la próxima fase.',
    books: 'Libros leídos',
    pages: 'Páginas',
    average: 'Nota media',
    rereads: 'Relecturas',
  },

  toast: {
    added: (title: string, s: string) => `«${title}» añadido a ${s}`,
    progressSaved: 'Progreso guardado',
  },
}

export type Strings = typeof t
