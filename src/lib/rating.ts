/** Puntuación interna de 1 a 10 (0 = sin puntuar), cada valor con su palabra. */
export const RATING_WORDS = [
  'Sin puntuar',
  'Un suplicio',
  'Muy flojo',
  'Flojo',
  'Irregular',
  'Pasable',
  'Correcto',
  'Bueno',
  'Muy bueno',
  'Excelente',
  'Imprescindible',
] as const

export function clampRating(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(10, Math.round(value)))
}

export function ratingWord(value: number): string {
  return RATING_WORDS[clampRating(value)]!
}

/** Texto para lectores de pantalla: «9 de 10, Excelente». */
export function ratingText(value: number): string {
  const v = clampRating(value)
  return v ? `${v} de 10, ${RATING_WORDS[v]}` : 'Sin puntuar'
}

/** Goodreads puntúa de 1 a 5: se multiplica por 2. */
export function fromGoodreads(stars: number): number {
  return clampRating(stars * 2)
}
