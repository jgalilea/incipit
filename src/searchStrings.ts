/**
 * Textos de Buscar y del cambio de edición. Aparte de strings.ts porque ese va entero en el JS del arranque, que tiene un
 * presupuesto (120 KB): estos solo los cargan las pantallas que los usan.
 */
const n = (x: number) => x.toLocaleString('es-ES')
const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`

export const searchText = {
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
    firstPublished: 'Primera publicación',
    editions: 'Ediciones',
    loading: 'Buscando…',
    noSpanish: 'Sin edición en español',
    savesSpanish: 'Es la edición en español que se guardará. Puedes cambiarla aquí o luego en la ficha.',
    savesOriginal: 'No hay edición en español: se guardará esta. Puedes cambiarla luego en la ficha.',
    savesPicked: 'Edición elegida por ti: se guardará esta y la app no la cambiará.',
    savesScanned: 'Es la edición que has escaneado: se guardará esta y la app no la cambiará.',
  },
  addedTo: (s: string) => `Añadido a ${s}`,
  sortLabel: 'Ordenar resultados',
  sorts: { relevance: 'Relevancia', year: 'Año', series: 'Saga', title: 'A–Z' } as const,
  seriesLoading: 'Buscando las sagas…',
  seriesSlow: 'Buscando las sagas en Wikidata, que va lenta…',
  seriesFailed: 'Las sagas no se pueden cargar ahora: Wikidata no responde. Las de tus libros sí se ven.',
  openBook: 'Abrir ficha',
}

export const scanText = {
  button: 'Escanear código de barras',
  title: 'Escanear código de barras',
  camera: 'Cámara',
  aim: 'Apunta al código de barras de la contraportada.',
  notBook: 'Ese código no es de un libro. Busca el que empieza por 978 o 979.',
  found: (isbn: string) => `Leído: ${isbn}`,
  noCamera: 'No se puede usar la cámara. Puedes escribir el ISBN.',
  type: 'ISBN',
  typeGo: 'Buscar',
  typeBad: 'Ese ISBN no está bien escrito.',
  looking: (isbn: string) => `Buscando el ISBN ${isbn}…`,
  offline: (isbn: string) => `Sin conexión: no se ha podido buscar el ISBN ${isbn}.`,
  failed: (isbn: string) => `No se ha podido buscar el ISBN ${isbn}: el catálogo no responde.`,
  result: 'Es este',
  restart: 'Volver a empezar',
  fromBne: 'No está en Open Library. Estos son los datos de la Biblioteca Nacional: revísalos antes de añadirlo.',
  nowhere: 'No lo hemos encontrado en ningún catálogo. El ISBN ya está puesto.',
}

export const exploreText = {
  title: 'Explorar por temática',
  results: (name: string) => `${name}: los más leídos, en español`,
  none: 'No hay en Open Library libros en español que podamos dar por buenos para este tema.',
  noneYet: 'Entre los primeros no hay ninguno claro de este tema. Puedes seguir mirando.',
  end: 'No hay más de este tema.',
  more: 'Ver más',
  loadingMore: 'Cargando más…',
  moreFailed: 'No se han podido cargar más.',
}

export const editionsText = {
  title: 'Cambiar edición',
  intro: 'La edición que se muestra en la ficha y en el resumen. Si eliges una, la app no la vuelve a cambiar.',
  loading: 'Buscando ediciones…',
  more: 'Ver más ediciones',
  current: 'Actual',
  choose: 'Elegir',
  automatic: 'Volver a la automática',
  none: 'No hay ediciones en el catálogo.',
}
