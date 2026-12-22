/** Normalización de textos para comparar títulos y autores. */

export const stripAccents = (s: string) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')

export const normalize = (s: string) =>
  stripAccents(s)
    .toLowerCase()
    .replace(/&/g, ' y ')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const STOP = new Set('el la los las un una de del y o a en the of and an to or le les des du et der die das und'.split(' '))

export const tokens = (s: string) =>
  normalize(s)
    .split(' ')
    .filter((w) => w && !STOP.has(w))

/** Parecido entre títulos (0-1): palabras compartidas sobre las del más largo. */
export function similarity(a: string, b: string): number {
  const A = new Set(tokens(a))
  const B = new Set(tokens(b))
  if (!A.size || !B.size) return 0
  let common = 0
  for (const x of A) if (B.has(x)) common++
  return common / Math.max(A.size, B.size)
}

export const surname = (author: string) =>
  tokens(author)
    .filter((w) => w.length > 1)
    .pop() ?? ''

/** ¿Coincide el autor (por apellido) con alguno de la lista? */
export function sameAuthor(author: string, names: readonly string[]): boolean {
  const s = surname(author)
  return !!s && names.some((n) => tokens(n).includes(s))
}

/**
 * Título limpio y saga, tal como los exporta Goodreads:
 * «Origen (Robert Langdon, #5)» → Origen / Robert Langdon / 5.
 */
export function splitTitle(raw: string): { title: string; series?: string; seriesIndex?: string } {
  let title = raw.trim()
  let series: string | undefined
  let seriesIndex: string | undefined
  const m = title.match(/\s*\(([^()]*?),?\s*#\s*([\d.]+(?:-\d+)?)\)\s*$/)
  if (m) {
    series = m[1]!.trim()
    seriesIndex = m[2]
    title = title.slice(0, m.index).trim()
  }
  title = title.replace(/\s*\((?:[^()]*)\)\s*$/, '').trim()
  return { title: cleanTitle(title), series, seriesIndex }
}

/**
 * Quita lo que sobra de un título del catálogo:
 *  - «(Spanish Edition)», «(Edición española)»…;
 *  - la mitad en otro idioma de los títulos bilingües
 *    («La espada rota / The Broken Sword» → «La espada rota»).
 */
export function cleanTitle(raw: string): string {
  let t = raw
    .replace(/\s*[([]\s*(spanish|english)\s+edition\s*[)\]]/gi, '')
    .replace(/\s*[([]\s*edici[oó]n\s+(en\s+)?(español|española|castellano)\s*[)\]]/gi, '')
    .replace(/\s*[-:]\s*spanish edition\s*$/i, '')
    .trim()
  const parts = t.split(/\s+\/\s+/)
  if (parts.length === 2) {
    const [a, b] = parts as [string, string]
    // Se queda con la mitad que parece española (casi siempre la primera).
    t = guessTitleLanguage(b) === 'es' && guessTitleLanguage(a) !== 'es' ? b : a
  }
  return t.trim()
}

/** Sin otra pista, ¿el título parece español o inglés? */
export function guessTitleLanguage(title: string): 'es' | 'en' | null {
  const n = ` ${normalize(title)} `
  const es = (n.match(/ (el|la|los|las|del|de|y|un|una|en) /g) ?? []).length + (/[áéíóúñ¿¡]/i.test(title) ? 2 : 0)
  const en = (n.match(/ (the|of|and|a|in|with|for) /g) ?? []).length
  return es > en ? 'es' : en > es ? 'en' : null
}

/** Años de una fecha libre de Open Library («March 2016», «2016-03-01»…). */
export const yearIn = (s: unknown) => Number(String(s ?? '').match(/\d{4}/)?.[0]) || undefined

/**
 * Sinopsis de Open Library sin lo que sobra: las notas de origen que van tras
 * una línea de guiones y el «([source][1])» del final.
 */
export function cleanDescription(text: string): string {
  return text
    .replace(/\r/g, '')
    .split(/\n\s*-{3,}\s*\n/)[0]!
    .replace(/[ \t]*\(\[source\]\[\d+\]\)[ \t]*/gi, '')
    .replace(/\s*\[source\]\s*$/i, '')
    .trim()
}
