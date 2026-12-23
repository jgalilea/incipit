import { useEffect, useRef, useState } from 'react'
import { CatalogError } from '../../catalog/openLibrary'
import { addFromSearch, hitsByIds, romanizeHits, search, type SearchHit } from '../../catalog/search'
import { deleteBook } from '../../db/repo'
import { seriesByTitle, seriesForWorks, seriesMembers, type WikidataSeries } from '../../catalog/wikidata'
import { normalize, splitTitle } from '../../catalog/text'
import { isSeriesQuery, querySeries, seriesOfHits, sortHits, type HitSort } from '../../catalog/searchSort'
import { SortControl, type SortOption } from '../../ui/SortControl'
import { useBooks } from '../../db/hooks'
import { today } from '../../lib/dates'
import type { Status } from '../../lib/model'
import type { MatchResult } from '../../catalog/match'
import { HitPreview } from './HitPreview'
import { navigate, replaceUrlSilently } from '../../router'
import { STATUS_LABEL, t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { useToast } from '../../ui/Toast'

const HIT_SORTS: SortOption<HitSort>[] = [
  { value: 'relevance', label: t.search.sorts.relevance },
  { value: 'year', label: t.search.sorts.year, dir: 'asc', says: t.sortSays.date },
  { value: 'series', label: t.search.sorts.series, dir: 'asc', says: t.sortSays.series },
  { value: 'title', label: t.search.sorts.title, dir: 'asc', says: t.sortSays.alpha },
]

/** Pausa antes de pedir las sagas a Wikidata (si se sigue escribiendo, no se piden). */
const SERIES_DELAY = 800

type State =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; hits: SearchHit[]; total: number } | { kind: 'error'; offline: boolean }

/** Buscar en el catálogo (Open Library, con preferencia por las ediciones en español) y añadir a un estado. */
export function Search({ initial }: { initial?: string }) {
  const [q, setQ] = useState(initial ?? '')
  const [state, setState] = useState<State>({ kind: 'idle' })
  const [open, setOpen] = useState<string | null>(null)
  // Edición que se guardaría de cada resultado ya abierto: la cabecera muestra su título y portada.
  const [chosen, setChosen] = useState<Record<string, { title: string; coverId?: number }>>({})
  // Lo añadido desde aquí (obra → libro y estado): su detalle sigue abierto con la confirmación.
  const [added, setAdded] = useState<Record<string, { id: string; status: Status }>>({})
  // Saga de cada resultado (de Wikidata), según va llegando.
  const [series, setSeries] = useState<Record<string, WikidataSeries>>({})
  // Orden elegido por el usuario para esta búsqueda (si no, relevancia, o saga si se busca una).
  const [userSort, setUserSort] = useState<HitSort | null>(null)
  const [reversed, setReversed] = useState(false)
  const [seriesLoading, setSeriesLoading] = useState(false)
  // Wikidata no respondió (lo vio el usuario el 23-12-2026: Wikimedia bloqueaba su Brave del ordenador).
  const [seriesFailed, setSeriesFailed] = useState(false)
  // Las sagas tardan (Wikidata va lenta): se avisa con cualquier orden, no solo con «Saga».
  const [seriesSlow, setSeriesSlow] = useState(false)
  const books = useBooks()
  const toast = useToast()
  const abort = useRef<AbortController>(undefined)
  const input = useRef<HTMLInputElement>(null)

  const run = async (term: string) => {
    abort.current?.abort()
    if (!term.trim()) return setState({ kind: 'idle' })
    const ctrl = new AbortController()
    abort.current = ctrl
    setState({ kind: 'loading' })
    try {
      const { hits, total } = await search(term, { signal: ctrl.signal })
      if (ctrl.signal.aborted) return
      setState({ kind: 'done', hits, total })
      // Autores en otro alfabeto («Лев Толстой»): romanizados en cuanto llegan, sin frenar la lista.
      const romanized = (list: SearchHit[]) =>
        void romanizeHits(list, { signal: ctrl.signal })
          .then((fixed) => {
            if (ctrl.signal.aborted || !fixed.length) return
            const byId = new Map(fixed.map((h) => [h.workId, h]))
            setState((st) => (st.kind === 'done' ? { ...st, hits: st.hits.map((h) => byId.get(h.workId) ?? h) } : st))
          })
          .catch(() => undefined)
      // La saga de todos los resultados, sin frenar la lista: primero por enlace directo y,
      // para los que falten, por título y autor (cada pasada, una sola consulta a Wikidata).
      // Un reintento como mucho: si Wikidata rechaza al navegador, insistir no sirve y lo alarga.
      setSeriesLoading(true)
      setSeriesFailed(false)
      setSeriesSlow(false)
      const slow = setTimeout(() => abort.current === ctrl && setSeriesSlow(true), 3000)
      ctrl.signal.addEventListener('abort', () => clearTimeout(slow))
      void (async () => {
        // Un momento antes de preguntar: mientras se escribe, cada búsqueda a medias no le cuesta
        // consultas a Wikidata (si llega otra búsqueda, esta se cancela antes).
        await new Promise((r) => setTimeout(r, SERIES_DELAY))
        if (ctrl.signal.aborted) return
        romanized(hits)
        const o = { signal: ctrl.signal, retries: 1 }
        let failed = false
        const failedAs = (e: unknown) => {
          if (!(e instanceof CatalogError && e.kind === 'aborted')) failed = true
          return new Map<string, WikidataSeries>()
        }
        const direct = await seriesForWorks(
          hits.map((h) => h.workId),
          o,
        ).catch(failedAs)
        if (ctrl.signal.aborted) return
        setSeries((s) => ({ ...s, ...Object.fromEntries(direct) }))
        const rest = hits.filter((h) => !direct.has(h.workId))
        const byTitle = await seriesByTitle(
          rest.map((h) => ({ workId: h.workId, titles: [h.title, splitTitle(h.title).title], author: h.authors[0] })),
          o,
        ).catch(failedAs)
        if (ctrl.signal.aborted) return
        if (failed) setSeriesFailed(true)
        setSeries((s) => ({ ...Object.fromEntries(byTitle), ...s }))
        // Si lo buscado es una saga, sus tomos que Open Library no devolvió (su ficha no
        // lleva el nombre de la saga: «El ritmo de la guerra»), sacados de Wikidata.
        const wanted = querySeries(term, hits, seriesOfHits(hits, { ...Object.fromEntries(byTitle), ...Object.fromEntries(direct) }))
        if (wanted) {
          const members = await seriesMembers(wanted.item, { signal: ctrl.signal }).catch(() => [])
          const have = new Set(hits.map((h) => h.workId))
          // Los números de tomo que ya están (Open Library repite obras: no se añade otra copia).
          const known = seriesOfHits(hits, { ...Object.fromEntries(byTitle), ...Object.fromEntries(direct) })
          const indexes = new Set(
            Object.values(known)
              .filter((x) => x.item === wanted.item && x.index)
              .map((x) => x.index),
          )
          const missing = members.filter((m) => m.workId && !have.has(m.workId) && !(m.index && indexes.has(m.index)))
          const extra = await hitsByIds(
            missing.map((m) => m.workId!),
            { signal: ctrl.signal },
          ).catch(() => [])
          if (ctrl.signal.aborted) return
          // Con el título en español de Wikidata: Open Library puede no tener edición en español
          // y devolver otra («Rytm Wojny I» por «El ritmo de la guerra»).
          const member = (h: SearchHit) => missing.find((m) => m.workId === h.workId)
          const added = extra.filter((h) => !have.has(h.workId)).map((h) => (member(h)?.spanish ? { ...h, title: member(h)!.title } : h))
          if (added.length) {
            setState((st) => (st.kind === 'done' ? { ...st, hits: [...st.hits, ...added] } : st))
            romanized(added)
            setSeries((s) => ({
              ...s,
              ...Object.fromEntries(added.map((h) => [h.workId, { ...wanted, index: member(h)?.index }] as const)),
            }))
          }
        }
      })()
        // Siempre se apaga (también si se cancela o falla), y solo si sigue siendo la búsqueda actual.
        .finally(() => {
          clearTimeout(slow)
          if (abort.current !== ctrl) return
          setSeriesLoading(false)
          setSeriesSlow(false)
        })
    } catch (e) {
      if (e instanceof CatalogError && e.kind === 'aborted') return
      setState({ kind: 'error', offline: e instanceof CatalogError && e.kind === 'offline' })
    }
  }

  // Búsqueda mientras se escribe, con una pausa para no saturar Open Library.
  useEffect(() => {
    const id = setTimeout(() => {
      void run(q)
      replaceUrlSilently({ name: 'search', q: q.trim() || undefined })
    }, 450)
    setUserSort(null)
    setReversed(false)
    return () => clearTimeout(id)
  }, [q])

  useEffect(() => {
    if (!initial) input.current?.focus()
    return () => abort.current?.abort()
  }, [])

  const inLibrary = new Map((books ?? []).filter((b) => b.workId).map((b) => [b.workId!, b]))
  const hits = state.kind === 'done' ? state.hits : []
  // Sin la de Wikidata (no responde, o no la tiene), la saga de los libros que ya tienes: así tocar la
  // saga de un libro guardado busca por saga también sin Wikidata.
  const librarySeries: Record<string, WikidataSeries> = {}
  for (const h of hits) {
    const b = inLibrary.get(h.workId)
    if (b?.series) librarySeries[h.workId] = { item: `biblioteca:${normalize(b.series)}`, name: b.series, index: b.seriesIndex, spanish: true }
  }
  const hitSeries = seriesOfHits(hits, { ...librarySeries, ...series })
  const sort: HitSort = userSort ?? (isSeriesQuery(q, hits, hitSeries) ? 'series' : 'relevance')
  const seriesNote = seriesLoading && (sort === 'series' || seriesSlow)
  const sorted = sortHits(hits, sort, hitSeries, Object.fromEntries(Object.entries(chosen).map(([k, v]) => [k, v.title])), reversed)

  const add = async (hit: SearchHit, status: Status, resolved: MatchResult | null, pinned: boolean) => {
    let book
    try {
      book = await addFromSearch(hit, status, today(), resolved, { pinned, series: hitSeries[hit.workId] })
    } catch (e) {
      // Antes fallaba en silencio: el botón parecía no hacer nada.
      console.error(e)
      return toast({ message: t.toast.addFailed })
    }
    setAdded((a) => ({ ...a, [hit.workId]: { id: book.id, status } }))
  }

  const undo = async (workId: string) => {
    const a = added[workId]
    if (!a) return
    try {
      await deleteBook(a.id)
      setAdded(({ [workId]: _, ...rest }) => rest)
    } catch (e) {
      console.error(e)
      toast({ message: 'No se ha podido deshacer. Quítalo desde su ficha.' })
    }
  }

  return (
    <main className="screen">
      <h1 className="page-title">{t.search.title}</h1>
      <form
        className="search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          void run(q)
          input.current?.blur()
        }}
      >
        <input
          ref={input}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.search.placeholder}
          aria-label={t.search.label}
          enterKeyHint="search"
        />
      </form>

      <div aria-live="polite" className="search-status">
        {state.kind === 'idle' && <p className="note">{t.search.hint}</p>}
        {state.kind === 'loading' && <p className="note">{t.search.searching}</p>}
        {state.kind === 'error' && (
          <p className="error">
            {state.offline ? t.search.offline : t.search.error}{' '}
            <button type="button" className="link-accent" onClick={() => run(q)}>
              {t.search.retry}
            </button>
          </p>
        )}
        {state.kind === 'done' && state.hits.length === 0 && <p className="note">{t.search.none}</p>}
      </div>

      {(hits.length > 1 || (hits.length > 0 && (seriesNote || seriesFailed))) && (
        <div className="hit-sort">
          {hits.length > 1 && (
            <SortControl
              label={t.search.sortLabel}
              value={sort}
              reversed={reversed}
              onChange={(v, r) => (setUserSort(v), setReversed(r))}
              options={HIT_SORTS}
            />
          )}
          {seriesNote && (
            <p className="note" role="status">
              {seriesSlow ? t.search.seriesSlow : t.search.seriesLoading}
            </p>
          )}
          {seriesFailed && (
            <p className="note" role="status">
              {t.search.seriesFailed}
            </p>
          )}
        </div>
      )}

      {hits.length > 0 && (
        <ul className="hits">
          {sorted.map((h) => {
            const justAdded = added[h.workId]
            // Lo recién añadido sigue mostrándose como resultado abierto, no como «En tu biblioteca».
            const mine = justAdded ? undefined : inLibrary.get(h.workId)
            const shown = { ...h, ...chosen[h.workId] }
            const expanded = open === h.workId
            return (
              <li key={h.workId} className={expanded ? 'open' : ''}>
                <button
                  type="button"
                  className="hit"
                  aria-expanded={mine ? undefined : expanded}
                  onClick={(e) =>
                    mine
                      ? navigate({ name: 'book', id: mine.id }, { cover: e.currentTarget.querySelector<HTMLElement>('.cover') })
                      : setOpen(expanded ? null : h.workId)
                  }
                >
                  <Cover book={shown} size="M" className="hit-cover" />
                  <span>
                    {/* Si llega la edición en español con otro título, el cambio entra con un fundido. */}
                    <b key={shown.title} className={shown.title !== h.title ? 'swap-in' : undefined}>
                      {shown.title}
                    </b>
                    <small>
                      {h.authors.slice(0, 2).join(', ')}
                      {h.year ? ` · ${h.year}` : ''}
                    </small>
                    {hitSeries[h.workId] && (
                      <small className="hit-series">
                        {t.book.series} · {t.book.seriesLine(hitSeries[h.workId]!.name, hitSeries[h.workId]!.index)}
                      </small>
                    )}
                    {/* Lo recién añadido, al cerrar el detalle: abierto lo dice la confirmación (y una línea más movería todo). */}
                    {(mine || (justAdded && !expanded)) && (
                      <small className="caps accent">{t.search.inLibrary(STATUS_LABEL[(mine ?? justAdded)!.status])}</small>
                    )}
                  </span>
                </button>
                {expanded && (
                  <HitPreview
                    hit={h}
                    added={justAdded?.status}
                    onAdd={(status, resolved, pinned) => add(h, status, resolved, pinned)}
                    onOpen={() => justAdded && navigate({ name: 'book', id: justAdded.id })}
                    onUndo={() => void undo(h.workId)}
                    onEdition={(e) => setChosen((c) => ({ ...c, [h.workId]: e }))}
                    knownSeries={hitSeries[h.workId]}
                    onClose={() => setOpen(null)}
                    onSeries={(found) => setSeries((s) => (s[h.workId] ? s : { ...s, [h.workId]: found }))}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}

      <p className="note manual-hint">
        {t.search.manualHint}{' '}
        <button type="button" className="link-accent" onClick={() => navigate({ name: 'manual' })}>
          {t.search.manual}
        </button>
      </p>
    </main>
  )
}
