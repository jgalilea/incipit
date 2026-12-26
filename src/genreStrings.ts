/**
 * Textos de los géneros (fase 4). Aparte de strings.ts porque ese va entero en el JS del arranque,
 * que tiene un presupuesto (120 KB): estos solo los cargan las pantallas que los usan.
 */
const n = (x: number) => x.toLocaleString('es-ES')

export const genreText = {
  title: 'Géneros',
  one: 'Género',
  none: 'Sin género',
  loading: 'Buscando…',
  change: 'Cambiar géneros',
  close: 'Cerrar los géneros',
  hint: 'Hasta tres. El primero es el principal.',
  main: (name: string) => `${name} (principal)`,
  saved: 'Géneros guardados',
  restore: 'Volver a los automáticos',
  restoring: 'Buscando los géneros…',
  restored: 'Géneros automáticos puestos',
  restoreFailed: 'No se han podido buscar ahora. Los tuyos siguen como estaban; prueba más tarde.',
  all: (count: number) => `Todos ${n(count)}`,
  chip: (name: string, count: number) => `${name} ${n(count)}`,
  bars: 'toca para ver los libros',
  without: (count: number) => `Sin género: ${n(count)}.`,
  undated: (count: number) =>
    count === 1
      ? 'Un libro no tiene fecha de lectura: cuenta aquí, pero no en las páginas por mes o año.'
      : `${n(count)} libros no tienen fecha de lectura: cuentan aquí, pero no en las páginas por mes o año.`,
  allUndated: 'Todas tus lecturas terminadas',
}
