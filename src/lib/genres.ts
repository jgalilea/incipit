/**
 * Los 18 géneros de Incipit (fase 4, decididos con el usuario el 25-12-2026): el id (en inglés) se
 * guarda en cada libro; el nombre y el grupo son solo para mostrarlos. Cómo se deducen de las
 * fuentes está en src/catalog/genreRules.ts; con qué temas se explora cada uno, en src/catalog/themes.ts.
 */
import type { Book } from './model'

export const GENRE_GROUPS = [
  { id: 'fiction', name: 'Ficción' },
  { id: 'nonfiction', name: 'No ficción' },
  { id: 'audience', name: 'Para' },
] as const

export const GENRES = [
  { id: 'fantasy', name: 'Fantasía', group: 'fiction' },
  { id: 'scifi', name: 'Ciencia ficción', group: 'fiction' },
  { id: 'horror', name: 'Terror', group: 'fiction' },
  { id: 'crime', name: 'Policiaca', group: 'fiction' },
  { id: 'thriller', name: 'Thriller', group: 'fiction' },
  { id: 'historical', name: 'Histórica', group: 'fiction' },
  { id: 'romance', name: 'Romántica', group: 'fiction' },
  { id: 'adventure', name: 'Aventuras', group: 'fiction' },
  { id: 'humor', name: 'Humor', group: 'fiction' },
  { id: 'literary', name: 'Narrativa', group: 'fiction' },
  { id: 'poetry', name: 'Poesía y teatro', group: 'fiction' },
  { id: 'comics', name: 'Cómic y manga', group: 'fiction' },
  { id: 'essay', name: 'Ensayo', group: 'nonfiction' },
  { id: 'history', name: 'Historia', group: 'nonfiction' },
  { id: 'biography', name: 'Biografía y memorias', group: 'nonfiction' },
  { id: 'popularScience', name: 'Divulgación', group: 'nonfiction' },
  { id: 'youngAdult', name: 'Juvenil', group: 'audience' },
  { id: 'children', name: 'Infantil', group: 'audience' },
] as const

export type GenreId = (typeof GENRES)[number]['id']

/** Géneros como mucho por libro. El primero es el principal. */
export const MAX_GENRES = 3

const NAMES = new Map<string, string>(GENRES.map((g) => [g.id, g.name]))

/** ¿Es un género que conoce esta versión? (De otro dispositivo pueden llegar otros.) */
export const isGenreId = (v: unknown): v is GenreId => typeof v === 'string' && NAMES.has(v)

export const genreName = (id: GenreId): string => NAMES.get(id)!

/** Los géneros de un libro que se pueden mostrar, con el principal primero. */
export const genresOf = (b: Book): GenreId[] => (b.genres?.ids ?? []).filter(isGenreId)

/** «Inés Vidal · Fantasía»: los autores y el género principal, para las filas de la biblioteca. */
export const authorsAndGenre = (b: Book): string => {
  const main = genresOf(b)[0]
  return [b.authors.join(', '), main && genreName(main)].filter(Boolean).join(' · ')
}

/** Libros por su género principal, de más a menos; si empatan, en el orden de la lista de géneros. */
export function byMainGenre(books: Book[]): { id: GenreId; books: Book[] }[] {
  return GENRES.map((g) => ({ id: g.id, books: books.filter((b) => genresOf(b)[0] === g.id) }))
    .filter((g) => g.books.length)
    .sort((a, b) => b.books.length - a.books.length)
}
