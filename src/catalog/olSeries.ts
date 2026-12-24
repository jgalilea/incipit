/**
 * La saga según las ediciones de Open Library: el respaldo de Wikidata
 * (decidido con el usuario el 24-12-2026: «Wikidata primero, Open Library de
 * respaldo»). El campo «series» de Open Library mezcla sagas con colecciones
 * de editorial («Booket», «Ave fénix», «Biblioteca de autor»), por eso solo
 * vale una saga con número de tomo que repitan al menos dos ediciones.
 * Medido con la biblioteca real (analisis.md §9): de 163 obras sin saga en
 * Wikidata, trae 6 bien (3 con el nombre en inglés) y 1 colección; de 20 con
 * saga sin número, completa el número de 5.
 */
import type { OLEdition } from './openLibrary'
import { normalize } from './text'

/** Colecciones de editorial y obras completas, no sagas. */
const COLLECTION =
  /\b(biblioteca|bibliotheque|library|coleccion|collection|coleccio|obras|obra completa|complete|bolsillo|pocket|clasicos|classics?|best ?seller|edicion|edition|serie negra|austral|booket|debolsillo|penguin|vintage|alianza|catedra|letras|narrativa|novela|ficcion|fiction|nova|minotauro|ediciones|editorial|libros|books|club|novels|works|werke|oeuvres|opere|manuscripts?|ave fenix)\b/

/** Más allá suelen ser números de colección («vol. 202»). */
const MAX_INDEX = 20

/** «Twilight -- bk. 2», «Tales of the Otori, #1», «Saga X (vol. 3)» → nombre y número. */
export function parseSeries(raw: string): { name: string; index: string } | null {
  const s = raw.trim()
  // Con más de un número («Mistborn (#7), Era 2 (#4), The Cosmere #16») no se sabe cuál es: no vale.
  if ((s.match(/\d+(?:[.,]\d+)?/g) ?? []).length !== 1) return null
  const m = /^(.*?)[\s,;:#(/-]*(?:n\.?[º°o]\.?\s*|nos?\.\s*|vol(?:\.|umen|ume)?\s*|libro\s*|tomo\s*|bk\.?\s*|book\s*|#)?(\d+(?:[.,]\d+)?)\s*[)/]?\s*$/i.exec(s)
  if (!m) return null
  // Lo que queda al final del nombre: «--», «bk.», «vol.», comas…
  const name = m[1]!
    .replace(/[\s,;:#(/-]*(?:\b(?:bk|book|vol|volume|volumen|libro|tomo|n|no|nº)\b\.?)?[\s,;:#(/.-]*$/i, '')
    .trim()
  const index = String(Number(m[2]!.replace(',', '.')))
  return name.length >= 3 && Number(index) <= MAX_INDEX && !COLLECTION.test(normalize(name)) ? { name, index } : null
}

/** La saga en la que coinciden al menos dos ediciones (mismo nombre y número), o null. */
export function seriesFromEditions(editions: OLEdition[]): { name: string; index: string } | null {
  const seen = new Map<string, { name: string; index: string; editions: Set<string> }>()
  for (const e of editions) {
    for (const raw of Array.isArray(e.series) ? e.series : []) {
      if (typeof raw !== 'string') continue
      const p = parseSeries(raw)
      if (!p) continue
      // «The Earthsea Cycle» y «Earthsea Cycle» son la misma.
      const key = `${normalize(p.name).replace(/^the /, '')}#${p.index}`
      const entry = seen.get(key) ?? { ...p, editions: new Set<string>() }
      entry.editions.add(e.key)
      seen.set(key, entry)
    }
  }
  const best = [...seen.values()].sort((a, b) => b.editions.size - a.editions.size)[0]
  return best && best.editions.size >= 2 ? { name: best.name, index: best.index } : null
}

/** Si el nombre de Open Library es el de alguna etiqueta de la saga de Wikidata (en español, multilingüe o inglés). */
export function sameSeries(name: string, labels: readonly string[]): boolean {
  const a = normalize(name).replace(/^the /, '')
  return labels.some((l) => {
    const b = normalize(l).replace(/^the /, '')
    return !!a && !!b && (a.includes(b) || b.includes(a))
  })
}
