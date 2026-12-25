/**
 * Textos de las Estadísticas. Aparte de strings.ts porque ese va entero en el JS del arranque, que
 * tiene un presupuesto (120 KB): estos solo los carga el Resumen.
 */
const n = (x: number) => x.toLocaleString('es-ES')
const n1 = (x: number) => x.toLocaleString('es-ES', { maximumFractionDigits: 1 })
const books = (x: number) => `${n(x)} ${x === 1 ? 'libro' : 'libros'}`

export const insightText = {
  view: 'Vista',
  tabs: { summary: 'Resumen', stats: 'Estadísticas' },
  compare: (label: string) => `Comparar con ${label}`,
  before: (label: string, value: string) => `${label}: ${value}`,
  noneInBar: 'Ninguno.',
  emptyBefore: (label: string) => `En ${label} no terminaste ningún libro.`,
  empty: 'No terminaste ningún libro en este periodo.',
  books,
  undated: (count: number) =>
    count === 1
      ? 'Un libro no tiene fecha de lectura: cuenta en todo menos en el ritmo.'
      : `${n(count)} libros no tienen fecha de lectura: cuentan en todo menos en el ritmo.`,
  bars: 'toca para ver los libros',
  genres: 'Géneros',
  noGenres: 'Ningún libro tiene género.',
  genreGroups: 'Ficción y no ficción',
  groups: { fiction: 'Ficción', nonfiction: 'No ficción', audience: 'Juvenil o infantil', none: 'Sin género' } as const,
  groupsNote: 'Según el género principal. Los que lo tienen juvenil o infantil no cuentan como ficción ni como no ficción.',
  length: 'Longitud',
  lengths: { short: 'Menos de 300', medium: '300–499', long: '500 o más' } as const,
  withoutPages: (count: number) =>
    count === 1 ? 'Un libro no tiene número de páginas y no sale aquí.' : `${n(count)} libros no tienen número de páginas y no salen aquí.`,
  pace: 'Ritmo',
  daysPerBook: 'Días por libro',
  pagesPerDay: 'Páginas al día',
  fastest: 'El más rápido',
  slowest: 'El más lento',
  days: (d: number) => `${n1(d)} d`,
  number: n1,
  paceNote: (count: number) =>
    count === 1 ? 'De la única lectura con fecha de inicio y de fin.' : `De las ${n(count)} lecturas con fecha de inicio y de fin.`,
  noPace: 'Ninguna lectura tiene fecha de inicio y de fin.',
  ratings: 'Tus notas',
  average: (a: number) => `media ${n1(a)}`,
  rating: (r: number) => `Nota ${r}`,
  unrated: (count: number) => (count === 1 ? 'Un libro sin puntuar.' : `${n(count)} libros sin puntuar.`),
  authors: 'Autores más leídos',
  decades: 'Década de publicación',
  decade: (d: number, oldest: number) => (d === oldest ? `Antes de ${oldest + 10}` : `${d}–${String(d + 9).slice(2)}`),
  withoutYear: (count: number) =>
    count === 1
      ? 'De un libro no se sabe cuándo se publicó por primera vez.'
      : `De ${n(count)} libros no se sabe cuándo se publicaron por primera vez.`,
  abandoned: 'Abandonados',
  noAbandoned: 'Ninguno en este periodo.',
  abandonedLine: (count: number, progress: number | null) =>
    `${books(count)}${progress === null ? '' : `, ${count === 1 ? 'dejado al' : 'dejados de media al'} ${n(Math.round(progress * 100))} %`}.`,
  seeBooks: 'Ver los libros',
  hideBooks: 'Ocultar los libros',
  waiting: 'Pendientes',
  today: 'hoy',
  noWaiting: 'No tienes ningún libro pendiente.',
  waitingLine: (count: number) => (count === 1 ? 'Un libro espera.' : `${n(count)} libros esperan.`),
  longest: 'El que más:',
  since: (days: number) => {
    if (days < 1) return 'desde hoy'
    if (days < 60) return days === 1 ? 'desde ayer' : `desde hace ${days} días`
    const months = Math.floor(days / 30.44)
    if (months < 24) return `desde hace ${months} meses`
    return `desde hace ${Math.floor(days / 365.25)} años`
  },
}
