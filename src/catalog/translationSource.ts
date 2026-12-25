/**
 * La sinopsis que se traduce: igual en la app y en el Worker (así la traducción guardada se sabe de
 * qué texto es). Módulo puro.
 */
import { cleanDescription } from './text'

/** Más allá de esto no se mira (y así las expresiones de limpieza no se atascan con textos raros). */
const MAX_INPUT = 20_000

/**
 * Cuánto se manda a traducir de una vez. Con el tope de 1.500 palabras-token de la respuesta
 * (worker/translate.ts), sobra para 3.000 letras latinas o cirílicas (unas 900 medidas); en chino,
 * japonés o coreano cada letra da el triple de texto, así que se manda menos.
 */
const LIMIT = 3000
const DENSE_LIMIT = 1000
const DENSE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g

/** La descripción de Open Library, limpia como la enseña la app. */
export const translationSource = (description: string): string =>
  cleanDescription(
    description
      .slice(0, MAX_INPUT)
      .replace(/[ \t]{3,}/g, '  ')
      .replace(/\n{3,}/g, '\n\n'),
  )

/** El principio del texto, cortado al final de una frase (o, si no la hay, de una palabra). */
export function cutForTranslation(text: string): { text: string; partial: boolean } {
  const limit = (text.match(DENSE)?.length ?? 0) > text.length * 0.2 ? DENSE_LIMIT : LIMIT
  if (text.length <= limit) return { text, partial: false }
  const head = text.slice(0, limit)
  let end = 0
  for (const m of head.matchAll(/(?:[.!?…]["»”’)\]]*(?=\s)|[。！？]["»”’」』)\]]*)/g)) end = m.index + m[0].length
  if (end < limit / 3) end = Math.max(head.lastIndexOf(' '), limit / 2)
  return { text: head.slice(0, end).trimEnd(), partial: true }
}
