/**
 * De los términos de cada fuente a los géneros de Incipit. Módulo puro.
 *
 * Cada término que encaja suma a su género: Wikidata (su «género», P136) y la BNE (campos 655 y
 * 653) pesan 3 y Open Library (sus temas, muy ruidosos) 1, con un tope por fuente. Hace falta sumar
 * 2 (un solo tema de Open Library no basta); quedan hasta tres, los que lleguen al 40 % del
 * primero. Juvenil e Infantil nunca van delante de otro género. Medido con la biblioteca real:
 * src/catalog/genres-real.test.ts.
 */
import { GENRES, MAX_GENRES, type GenreId } from '../lib/genres'

export interface GenreSources {
  wikidata?: string[]
  bne?: string[]
  openLibrary?: string[]
}

/** Sobre el término en minúsculas y sin tildes (español, inglés y algo de francés). */
const RULES: [GenreId, RegExp][] = [
  ['scifi', /science[- ]fiction|ciencia[- ]ficcion|sci-fi|space opera|cyberpunk|ciberpunk|distop|dystop|posapocal|post-?apocal|novela planetaria|viajes en el tiempo|novelas del espacio|steampunk/],
  ['fantasy', /fantas(y|ia|tic)|mitopoeia|litrpg|realismo magico/],
  // «Terrorismo» no es terror.
  ['horror', /terror(?!is)|horror|gotic|gothic|vampir/],
  // Sin «policies».
  ['crime', /policia[cl]|detective|mystery|misterio|crime fiction|novela negra/],
  ['thriller', /thriller|suspens|espionage|espionaje|spy stories|conspirativ/],
  ['historical', /historical fiction|fiction, historical|fiction \/ historical|ficcion historica|novelas? historica|misterio historico/],
  ['romance', /romance|ficcion romantica|novela romantica|love stories/],
  ['adventure', /aventura|adventure|novela del oeste|western stories|supervivencia/],
  ['humor', /humor|satir|parodia/],
  ['poetry', /^poesia|^poetry|poems|^teatro|plays$|obra de teatro/],
  ['literary', /ficcion psicologica|psychological fiction|novela filosofica|ficcion filosofica|novela realista|classic literature|fiction, literary|ficcion: general y literaria|novelas (psicologicas|sociales)|fiction, classics/],
  ['comics', /\bcomics\b|comic books?|comic strips?|graphic novels?|novelas? graficas?|historietas?|\bmanga\b|\btebeos?\b/],
  ['essay', /ensayo|essays|philosophy$|nonfiction/],
  ['history', /^historia$|^history$|politica mundial/],
  ['biography', /biograph|biografia|memorias|autobiograph/],
  ['popularScience', /divulgacion|popular science|popular works/],
  ['youngAdult', /juvenil|young adult|jovenes adultos|teen fiction|jeunesse/],
  ['children', /infantil(?!\/juv)|para ninos|children's (stories|fiction)|picture book/],
]

/** Etiquetas que no dicen de qué va el libro: listas de varios géneros, colecciones, premios y adaptaciones. */
const NOISE = /science fiction, fantasy|fantasy, horror|series:|collection|award|bestseller|reading level|adaptations?\b/

/** Los géneros a los que apunta un término (ninguno, uno o varios). */
export function genresOfTerm(term: string): GenreId[] {
  const t = term
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  if (NOISE.test(t)) return []
  if (/ciencia ficcion fantastica/.test(t)) return ['scifi', 'fantasy']
  return RULES.filter(([, re]) => re.test(t)).map(([id]) => id)
}

const WEIGHTS: Record<keyof GenreSources, { weight: number; cap: number }> = {
  wikidata: { weight: 3, cap: 6 },
  bne: { weight: 3, cap: 6 },
  openLibrary: { weight: 1, cap: 4 },
}
const MIN_SCORE = 2
const isAudience = (id: GenreId) => id === 'youngAdult' || id === 'children'
const ORDER = new Map(GENRES.map((g, i) => [g.id, i]))

/** Hasta tres géneros de un libro, con el principal primero. Vacío si las fuentes no dan para ninguno. */
export function genresFromSources(sources: GenreSources): GenreId[] {
  const score = new Map<GenreId, number>()
  for (const [source, { weight, cap }] of Object.entries(WEIGHTS) as [keyof GenreSources, { weight: number; cap: number }][]) {
    const own = new Map<GenreId, number>()
    for (const term of sources[source] ?? []) for (const id of genresOfTerm(term)) own.set(id, (own.get(id) ?? 0) + weight)
    for (const [id, n] of own) score.set(id, (score.get(id) ?? 0) + Math.min(cap, n))
  }
  const ranked = [...score]
    .filter(([, n]) => n >= MIN_SCORE)
    .sort((a, b) => Number(isAudience(a[0])) - Number(isAudience(b[0])) || b[1] - a[1] || ORDER.get(a[0])! - ORDER.get(b[0])!)
  const top = ranked[0]?.[1] ?? 0
  return ranked
    .filter(([, n], i) => i === 0 || n >= Math.max(MIN_SCORE, top * 0.4))
    .slice(0, MAX_GENRES)
    .map(([id]) => id)
}
