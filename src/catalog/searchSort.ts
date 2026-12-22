/**
 * Orden de la lista de Buscar (decisiones.md, «Orden en Buscar»): relevancia
 * (la de Open Library), año, saga o A–Z. Si lo buscado es el nombre de una
 * saga, se ordena solo por tomo.
 */
import type { SearchHit } from './search'
import { normalize } from './text'
import type { WikidataSeries } from './wikidata'

export type HitSort = 'relevance' | 'year' | 'series' | 'title'

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

const key = (h: SearchHit) => `${normalize(h.title)}|${normalize(h.authors[0] ?? '')}`

/**
 * La saga de cada resultado. Open Library tiene a veces la misma obra dos
 * veces (dos «Juramentada» de Sanderson): si una tiene saga en Wikidata y la
 * otra no, la otra hereda la suya.
 */
export function seriesOfHits(hits: SearchHit[], found: Record<string, WikidataSeries>): Record<string, WikidataSeries> {
  const byKey = new Map<string, WikidataSeries>()
  for (const h of hits) if (found[h.workId] && !byKey.has(key(h))) byKey.set(key(h), found[h.workId]!)
  const out: Record<string, WikidataSeries> = {}
  for (const h of hits) {
    const s = found[h.workId] ?? byKey.get(key(h))
    if (s) out[h.workId] = s
  }
  return out
}

/** ¿Lo buscado es el nombre de una saga de los resultados (con al menos dos tomos)? */
export function isSeriesQuery(q: string, hits: SearchHit[], series: Record<string, WikidataSeries>): boolean {
  const nq = normalize(q)
  if (nq.length < 4) return false
  const counts = new Map<string, number>()
  for (const h of hits) {
    const s = series[h.workId]
    if (s) counts.set(normalize(s.name), (counts.get(normalize(s.name)) ?? 0) + 1)
  }
  return [...counts].some(([name, n]) => n >= 2 && (name.includes(nq) || nq.includes(name)))
}

const index = (s?: WikidataSeries) => {
  const n = parseFloat((s?.index ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : Infinity
}

/** Los resultados en el orden pedido. `titles`: el título que se ve (el de la edición en español si ya llegó). */
export function sortHits(
  hits: SearchHit[],
  sort: HitSort,
  series: Record<string, WikidataSeries>,
  titles: Record<string, string> = {},
): SearchHit[] {
  if (sort === 'relevance') return hits
  const title = (h: SearchHit) => titles[h.workId] ?? h.title
  // Con empate, se respeta la relevancia (sort es estable).
  const list = [...hits]
  if (sort === 'title') return list.sort((a, b) => collator.compare(title(a), title(b)))
  if (sort === 'year') return list.sort((a, b) => (a.year ?? Infinity) - (b.year ?? Infinity))
  // Saga: por nombre de saga y tomo; sin saga, al final (por relevancia).
  return list.sort((a, b) => {
    const sa = series[a.workId]
    const sb = series[b.workId]
    if (!sa || !sb) return sa ? -1 : sb ? 1 : 0
    return collator.compare(sa.name, sb.name) || index(sa) - index(sb)
  })
}
