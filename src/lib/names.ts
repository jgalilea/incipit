/**
 * Nombres de autor en alfabeto latino (decidido con el usuario el 23-12-2026):
 * los que vienen en otro alfabeto («Лев Толстой», «村上春樹») se romanizan, pero
 * no se traducen al español: «Leo Tolstoy» se queda así. Módulo pequeño: lo usa
 * el arranque de la app (¿hay libros que repasar?).
 */

/** ¿Están todas sus letras en alfabeto latino? (Lo que no son letras no cuenta.) */
export const isLatinName = (name: string): boolean => !/[^\p{Script=Latin}\P{L}]/u.test(name)
