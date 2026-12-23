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

/** La saga que se está buscando, si lo buscado es su nombre (y tiene al menos dos tomos entre los resultados). */
export function querySeries(q: string, hits: SearchHit[], series: Record<string, WikidataSeries>): WikidataSeries | null {
  const nq = normalize(q)
  if (nq.length < 4) return null
  const counts = new Map<string, { s: WikidataSeries; n: number }>()
  for (const h of hits) {
    const s = series[h.workId]
    if (!s) continue
    const c = counts.get(s.item) ?? { s, n: 0 }
    c.n++
    counts.set(s.item, c)
  }
  const best = [...counts.values()]
    .filter(({ s, n }) => n >= 2 && (normalize(s.name).includes(nq) || nq.includes(normalize(s.name))))
    .sort((a, b) => b.n - a.n)[0]
  return best?.s ?? null
}

/** ¿Lo buscado es el nombre de una saga de los resultados? */
export const isSeriesQuery = (q: string, hits: SearchHit[], series: Record<string, WikidataSeries>) => !!querySeries(q, hits, series)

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
  reversed = false,
): SearchHit[] {
  if (sort === 'relevance') return hits
  const title = (h: SearchHit) => titles[h.workId] ?? h.title
  const sign = reversed ? -1 : 1
  // Lo que no tiene el dato (año, saga) va siempre al final; con empate, se respeta la relevancia (sort es estable).
  const last = <V>(va: V | undefined, vb: V | undefined, cmp: (x: V, y: V) => number) =>
    va === undefined || vb === undefined ? (va === undefined ? 1 : 0) - (vb === undefined ? 1 : 0) : sign * cmp(va, vb)
  const list = [...hits]
  if (sort === 'title') return list.sort((a, b) => sign * collator.compare(title(a), title(b)))
  if (sort === 'year') return list.sort((a, b) => last(a.year, b.year, (x, y) => x - y))
  // Saga: por nombre de saga y tomo.
  return list.sort((a, b) =>
    last(series[a.workId], series[b.workId], (sa, sb) => collator.compare(sa.name, sb.name) || index(sa) - index(sb)),
  )
}
