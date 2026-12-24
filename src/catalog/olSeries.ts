/**
 * La saga según las ediciones de Open Library: el respaldo de Wikidata
 * (decidido con el usuario el 24-12-2026: «Wikidata primero, Open Library de
 * respaldo»). El campo «series» de Open Library mezcla sagas con colecciones
 * de editorial («Booket», «Ave fénix», «Biblioteca de autor»), por eso solo
 * vale una saga con número de tomo que repitan al menos dos ediciones (y más
 * que cualquier otra). Medido con la biblioteca real en analisis.md §9.
 *
 * Open Library la puede editar cualquiera: los textos se leen con un tope de
 * longitud y sin expresiones que se disparen con textos preparados (tercera
 * revisión independiente, 24-12-2026: 6 KB tardaban 28 s).
 */
import type { OLEdition } from './openLibrary'
import { normalize } from './text'

/** Colecciones de editorial, obras completas y lecturas graduadas, no sagas (sobre el texto normalizado). */
const COLLECTION = new RegExp(
  '\\b(' +
    [
      'biblioteca', 'bibliotheque', 'library', 'coleccion', 'collection', 'coleccio', 'obras', 'obra completa', 'complete',
      'bolsillo', 'pocket', 'clasicos', 'classics?', 'best ?seller', 'edicion', 'edition', 'serie negra', 'austral', 'booket',
      'debolsillo', 'destinolibro', 'penguin', 'vintage', 'alianza', 'catedra', 'letras', 'narrativa', 'novela', 'ficcion',
      'fiction', 'nova', 'minotauro', 'ediciones', 'editorial', 'libros', 'books', 'club', 'novels', 'works', 'werke', 'oeuvres',
      'opere', 'manuscripts?', 'ave fenix', 'plaza y janes', 'tor', 'daw', 'bantam', 'corgi', 'gollancz', 'readers?', 'level',
      'nivel', 'stage', 'step',
    ].join('|') +
    ')\\b',
)

/** Más allá suelen ser números de colección («vol. 202»). */
const MAX_INDEX = 20
/** Una saga no ocupa más; lo que pase de aquí no se lee. */
const MAX_LENGTH = 120

/** Lo que va entre el nombre y el número: «, #», « -- bk.», « ; t.», «(vol.», «n.º»… */
const SEPARATORS = /[\s,;:#(/.\-–—]+$/u
// Sin \b, que en JavaScript no entiende de tildes: «Fundación» perdía la «n» final.
const MARKER = /(?<![\p{L}\p{N}])(?:bk|book|vol|volume|volumen|libro|tomo|t|v|n\.?º|nº|n°|no|nos|nr|num|núm|número|number|part|parte|pt)$/iu

/** «Twilight -- bk. 2», «Tales of the Otori, #1», «Fundación ; t. 2», «Harry Potter ; 1.» → nombre y número. */
export function parseSeries(raw: string): { name: string; index: string } | null {
  if (typeof raw !== 'string' || raw.length > MAX_LENGTH) return null
  const s = raw.replace(/[[\]]/g, '').trim().replace(/\.$/, '')
  // Con más de un número («Mistborn (#7), Era 2 (#4), The Cosmere #16») no se sabe cuál es: no vale.
  const numbers = s.match(/\d+(?:[.,]\d+)?/g) ?? []
  if (numbers.length !== 1) return null
  const m = /(\d+(?:[.,]\d+)?)\s*\)?$/.exec(s)
  // El número va al final; «007» no es un tomo.
  if (!m || /^00/.test(m[1]!)) return null
  let name = s.slice(0, m.index)
  // Fuera separadores y abreviaturas del final, de una en una (con el tope de longitud, pocas vueltas).
  for (let before = ''; before !== name; ) {
    before = name
    name = name.replace(SEPARATORS, '').replace(MARKER, '')
  }
  name = name.trim()
  const index = String(Number(m[1]!.replace(',', '.')))
  return name.length >= 3 && Number(index) <= MAX_INDEX && !COLLECTION.test(normalize(name)) ? { name, index } : null
}

/**
 * La saga en la que coinciden al menos dos ediciones (mismo nombre y número) y más que en cualquier otra;
 * si empatan dos (dos números, o saga y subsaga), no se sabe cuál es: null.
 */
export function seriesFromEditions(editions: OLEdition[]): { name: string; index: string } | null {
  const seen = new Map<string, { name: string; index: string; editions: Set<string> }>()
  for (const e of editions) {
    for (const raw of Array.isArray(e.series) ? e.series : []) {
      const p = parseSeries(raw)
      if (!p) continue
      // «The Earthsea Cycle» y «Earthsea Cycle» son la misma.
      const key = `${normalize(p.name).replace(/^the /, '')}#${p.index}`
      const entry = seen.get(key) ?? { ...p, editions: new Set<string>() }
      entry.editions.add(e.key)
      seen.set(key, entry)
    }
  }
  const [best, second] = [...seen.values()].sort((a, b) => b.editions.size - a.editions.size)
  if (!best || best.editions.size < 2 || (second && second.editions.size === best.editions.size)) return null
  return { name: best.name, index: best.index }
}

/** Palabras que no distinguen una saga de otra («The Twilight Saga» = «Twilight»). */
const GENERIC = /\b(the|saga|series|serie|cycle|ciclo|trilogy|trilogia|chronicles|cronicas|sequence)\b/g
const core = (s: string) => normalize(s).replace(GENERIC, ' ').replace(/\s+/g, ' ').trim()

/**
 * Si el nombre de Open Library es el de alguna etiqueta de la saga de Wikidata (en español, multilingüe o
 * inglés). Iguales, sin contar las palabras genéricas: «Discworld: Rincewind» no es «Discworld».
 */
export function sameSeries(name: string, labels: readonly string[]): boolean {
  const a = core(name)
  return !!a && labels.some((l) => core(l) === a)
}
