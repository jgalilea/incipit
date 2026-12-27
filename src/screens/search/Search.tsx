import { useEffect, useRef, useState } from 'react'
import { CatalogError } from '../../catalog/openLibrary'
import { addFromSearch, explore, hitsByIds, preloadWork, romanizeHits, search, type SearchHit } from '../../catalog/search'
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
import { exploreText, scanText, searchText } from '../../searchStrings'
import { lookupIsbn } from '../../catalog/lookup'
import type { Candidate } from '../../catalog/edition'
import { prepareDraft } from '../book/draft'
import { IsbnScanner } from './IsbnScanner'
import { GENRES, genreName, isGenreId, type GenreId } from '../../lib/genres'
import { Cover } from '../../ui/Cover'
import { useToast } from '../../ui/Toast'

const HIT_SORTS: SortOption<HitSort>[] = [
  { value: 'relevance', label: searchText.sorts.relevance },
  { value: 'year', label: searchText.sorts.year, dir: 'asc', says: t.sortSays.date },
  { value: 'series', label: searchText.sorts.series, dir: 'asc', says: t.sortSays.series },
  { value: 'title', label: searchText.sorts.title, dir: 'asc', says: t.sortSays.alpha },
]

/** Pausa antes de pedir las sagas a Wikidata y de adelantar el primer resultado (si se sigue escribiendo, no se piden). */
const SERIES_DELAY = 800

type State =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; hits: SearchHit[]; total: number } | { kind: 'error'; offline: boolean }

/**
 * Lo ya cargado al explorar cada tema, mientras la app esté abierta: al volver de una ficha siguen
 * las mismas páginas, sin pedir nada otra vez (tampoco las sagas a Wikidata).
 */
const themeResults = new Map<GenreId, { hits: SearchHit[]; offset: number; done: boolean }>()
const themeSeries: Record<string, WikidataSeries> = {}
/** Obras de temas cuya saga ya se preguntó (la tengan o no). */
const themeAsked = new Set<string>()

/** Buscar en el catálogo (Open Library, con preferencia por las ediciones en español) y añadir a un estado. */
export function Search({ initial, initialTheme }: { initial?: string; initialTheme?: string }) {
  const [q, setQ] = useState(initial ?? '')
  const [theme, setTheme] = useState<GenreId | null>(!initial && isGenreId(initialTheme) ? initialTheme : null)
  // El tema elegido, al día también dentro de los temporizadores.
  const themeRef = useRef(theme)
  const [more, setMore] = useState<'idle' | 'loading' | 'error'>('idle')
  const [scanning, setScanning] = useState(false)
  // Un ISBN escaneado: buscándolo, que ha fallado, o su resultado (con la edición escaneada).
  const [scan, setScan] = useState<
    { isbn: string; phase: 'loading' | 'error' | 'offline' } | { isbn: string; phase: 'found'; edition: Candidate } | null
  >(null)
  const scanRef = useRef(false)
  const [state, setState] = useState<State>(() => {
    const cached = theme && themeResults.get(theme)
    return cached ? { kind: 'done', hits: cached.hits, total: cached.hits.length } : { kind: 'idle' }
  })
  // Hasta dónde se ha pedido del tema, y si ya no hay más.
  const offset = useRef((theme && themeResults.get(theme)?.offset) || 0)
  const exhausted = useRef((theme && themeResults.get(theme)?.done) || false)
  const [open, setOpen] = useState<string | null>(null)
  // El resultado abierto, al día también dentro de los temporizadores.
  const openRef = useRef(open)
  openRef.current = open
  // Lo que se está adelantando: el primer resultado de la última búsqueda.
  const preload = useRef<{ workId: string; ctrl: AbortController }>(undefined)
  // Edición que se guardaría de cada resultado ya abierto: la cabecera muestra su título y portada.
  const [chosen, setChosen] = useState<Record<string, { title: string; coverId?: number }>>({})
  // Lo añadido desde aquí (obra → libro y estado): su detalle sigue abierto con la confirmación.
  const [added, setAdded] = useState<Record<string, { id: string; status: Status }>>({})
  // Saga de cada resultado (de Wikidata), según va llegando.
  const [series, setSeries] = useState<Record<string, WikidataSeries>>(() => ({ ...themeSeries }))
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

  /**
   * Los autores romanizados y las sagas de unos resultados, sin frenar la lista. `term`: lo buscado
   * (si es una saga, se completa); vacío al explorar un tema.
   */
  const loadSeries = (hits: SearchHit[], ctrl: AbortController, term: string) => {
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
      else if (!term) {
        // De un tema: lo preguntado se recuerda, para no repetirlo al volver ni al cargar más.
        hits.forEach((h) => themeAsked.add(h.workId))
        Object.assign(themeSeries, Object.fromEntries(byTitle), Object.fromEntries(direct))
      }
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
  }

  /**
   * Pide de antemano la obra y las ediciones del primer resultado, tras la misma pausa que las sagas. Se
   * cancela con otra búsqueda, al salir o al abrir otro resultado (lo que pide el usuario va antes).
   */
  const preloadFirst = (hits: SearchHit[], search: AbortController) => {
    const first = hits[0]
    if (!first) return
    const ctrl = new AbortController()
    search.signal.addEventListener('abort', () => ctrl.abort())
    preload.current = { workId: first.workId, ctrl }
    const timer = setTimeout(() => {
      // Con un resultado ya abierto, no se le quita sitio.
      if (!hits.some((h) => h.workId === openRef.current)) void preloadWork(first.workId, ctrl.signal).catch(() => undefined)
    }, SERIES_DELAY)
    ctrl.signal.addEventListener('abort', () => clearTimeout(timer))
  }

  /** Abrir o cerrar un resultado. */
  const toggleHit = (workId: string) => {
    const next = open === workId ? null : workId
    if (next && preload.current && preload.current.workId !== next) preload.current.ctrl.abort()
    setOpen(next)
  }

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
      loadSeries(hits, ctrl, term)
      preloadFirst(hits, ctrl)
    } catch (e) {
      if (e instanceof CatalogError && e.kind === 'aborted') return
      setState({ kind: 'error', offline: e instanceof CatalogError && e.kind === 'offline' })
    }
  }

  /** Las sagas de lo que aún no se ha preguntado de un tema. */
  const loadThemeSeries = (hits: SearchHit[], ctrl: AbortController) => {
    const pending = hits.filter((h) => !themeAsked.has(h.workId))
    if (pending.length) loadSeries(pending, ctrl, '')
  }

  const newRequest = () => {
    abort.current?.abort()
    const ctrl = new AbortController()
    abort.current = ctrl
    setSeriesLoading(false)
    setSeriesSlow(false)
    setSeriesFailed(false)
    setMore('idle')
    return ctrl
  }

  /** Los primeros de un tema (o lo que ya se había cargado de él). */
  const showTheme = async (id: GenreId) => {
    const ctrl = newRequest()
    const cached = themeResults.get(id)
    if (cached) {
      offset.current = cached.offset
      exhausted.current = cached.done
      setState({ kind: 'done', hits: cached.hits, total: cached.hits.length })
      return loadThemeSeries(cached.hits, ctrl)
    }
    setState({ kind: 'loading' })
    try {
      const page = await explore(id, { signal: ctrl.signal })
      if (ctrl.signal.aborted) return
      offset.current = page.offset
      exhausted.current = page.done
      setState({ kind: 'done', hits: page.hits, total: page.hits.length })
      loadThemeSeries(page.hits, ctrl)
    } catch (e) {
      if (ctrl.signal.aborted) return
      setState({ kind: 'error', offline: e instanceof CatalogError && e.kind === 'offline' })
    }
  }

  const loadMore = async () => {
    const ctrl = abort.current
    const id = themeRef.current
    if (!ctrl || !id || state.kind !== 'done' || more === 'loading') return
    setMore('loading')
    try {
      const page = await explore(id, { signal: ctrl.signal, offset: offset.current, skip: state.hits.map((h) => h.workId) })
      if (ctrl.signal.aborted) return
      offset.current = page.offset
      exhausted.current = page.done
      setState((st) => (st.kind === 'done' ? { ...st, hits: [...st.hits, ...page.hits] } : st))
      setMore('idle')
      loadThemeSeries(page.hits, ctrl)
    } catch {
      if (!ctrl.signal.aborted) setMore('error')
    }
  }

  const toggleTheme = (id: GenreId) => {
    const next = themeRef.current === id ? null : id
    themeRef.current = next
    setTheme(next)
    setUserSort(null)
    setReversed(false)
    setOpen(null)
    replaceUrlSilently({ name: 'search', theme: next ?? undefined })
    if (next) return void showTheme(next)
    newRequest()
    setState({ kind: 'idle' })
  }

  // Deja el tema o lo escaneado (y cancela lo que estuviera cargando).
  const leave = () => {
    newRequest()
    themeRef.current = null
    setTheme(null)
    scanRef.current = false
    setScan(null)
    setOpen(null)
    setState({ kind: 'idle' })
  }

  const type = (value: string) => {
    setQ(value)
    if (scanRef.current || (themeRef.current && value.trim())) leave()
  }

  /** Un ISBN leído: a la biblioteca, a su ficha previa o al alta (src/catalog/lookup.ts). */
  const lookUp = async (isbn: string) => {
    setScanning(false)
    leave()
    scanRef.current = true
    setQ('')
    setUserSort(null)
    setSeries({})
    setScan({ isbn, phase: 'loading' })
    replaceUrlSilently({ name: 'search' })
    const ctrl = newRequest()
    try {
      const found = await lookupIsbn(isbn, { signal: ctrl.signal })
      if (ctrl.signal.aborted) return
      if (found.kind === 'library') return navigate({ name: 'book', id: found.bookId })
      if (found.kind === 'preview') {
        setState({ kind: 'done', hits: [found.hit], total: 1 })
        setOpen(found.hit.workId)
        return setScan({ isbn, phase: 'found', edition: found.edition })
      }
      const f = found.kind === 'bne' ? found.fields : undefined
      prepareDraft(
        isbn,
        f
          ? {
              title: f.title,
              authors: f.authors.join(', '),
              pages: f.pages ? String(f.pages) : '',
              publisher: f.publisher ?? '',
              year: f.year ? String(f.year) : '',
            }
          : {},
        found.kind === 'bne' ? 'bne' : 'manual',
      )
      navigate({ name: 'manual', isbn })
    } catch (e) {
      if (ctrl.signal.aborted) return
      console.error(e)
      setScan({ isbn, phase: e instanceof CatalogError && e.kind === 'offline' ? 'offline' : 'error' })
    }
  }

  // Lo cargado del tema (también con los autores ya romanizados), para la vuelta.
  useEffect(() => {
    if (theme && state.kind === 'done') themeResults.set(theme, { hits: state.hits, offset: offset.current, done: exhausted.current })
  }, [theme, state])

  // Búsqueda mientras se escribe, con una pausa para no saturar Open Library.
  useEffect(() => {
    const id = setTimeout(() => {
      // Sin nada escrito y explorando un tema, no hay nada que buscar ni que borrar.
      if ((themeRef.current || scanRef.current) && !q.trim()) return
      void run(q)
      replaceUrlSilently({ name: 'search', q: q.trim() || undefined })
    }, 450)
    setUserSort(null)
    setReversed(false)
    return () => clearTimeout(id)
  }, [q])

  useEffect(() => {
    if (themeRef.current) void showTheme(themeRef.current)
    else if (!initial) input.current?.focus()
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

  const add = async (hit: SearchHit, status: Status, resolved: MatchResult | null, pinned: boolean, edition?: Candidate) => {
    let book
    try {
      book = await addFromSearch(hit, status, today(), resolved, { pinned, edition, series: hitSeries[hit.workId] })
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
      <h1 className="page-title">{searchText.title}</h1>
      <form
        className="search-form"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          if (!(themeRef.current || scanRef.current) || q.trim()) void run(q)
          input.current?.blur()
        }}
      >
        <input
          ref={input}
          type="search"
          value={q}
          onChange={(e) => type(e.target.value)}
          placeholder={searchText.placeholder}
          aria-label={searchText.label}
          enterKeyHint="search"
        />
        <button type="button" className="scan-button" aria-label={scanText.button} title={scanText.button} onClick={() => setScanning(true)}>
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 8V4h4M17 4h4v4M21 16v4h-4M7 20H3v-4M7 8v8M10.5 8v8M13.5 8v8M17 8v8" />
          </svg>
        </button>
      </form>
      {scanning && <IsbnScanner onIsbn={(isbn) => void lookUp(isbn)} onCancel={() => setScanning(false)} />}

      {scan && (
        <section className="scan-result" aria-live="polite">
          {scan.phase === 'loading' && <p className="note">{scanText.looking(scan.isbn)}</p>}
          {(scan.phase === 'error' || scan.phase === 'offline') && (
            <>
              <p className="error">{scan.phase === 'offline' ? scanText.offline(scan.isbn) : scanText.failed(scan.isbn)}</p>
              <div className="actions">
                <button type="button" className="btn btn-solid" onClick={() => void lookUp(scan.isbn)}>
                  {searchText.retry}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    prepareDraft(scan.isbn, {}, undefined)
                    navigate({ name: 'manual', isbn: scan.isbn })
                  }}
                >
                  {searchText.manual}
                </button>
              </div>
            </>
          )}
          {scan.phase === 'found' && <h2 className="explore-results">{scanText.result}</h2>}
          <button type="button" className="link-accent caps" onClick={leave}>
            {scanText.restart}
          </button>
        </section>
      )}

      {!q.trim() && !scan && (
        <section className="explore">
          <h2 className="caps">{exploreText.title}</h2>
          <div className="chips" role="group" aria-label={exploreText.title}>
            {GENRES.map((g) => (
              <button key={g.id} type="button" className="chip" aria-pressed={theme === g.id} onClick={() => toggleTheme(g.id)}>
                {g.name}
              </button>
            ))}
          </div>
          {theme && <h3 className="explore-results">{exploreText.results(genreName(theme))}</h3>}
        </section>
      )}

      <div aria-live="polite" className="search-status">
        {state.kind === 'idle' && !scan && <p className="note">{searchText.hint}</p>}
        {state.kind === 'loading' && <p className="note">{searchText.searching}</p>}
        {state.kind === 'error' && (
          <p className="error">
            {state.offline ? searchText.offline : searchText.error}{' '}
            <button type="button" className="link-accent" onClick={() => (theme ? void showTheme(theme) : void run(q))}>
              {searchText.retry}
            </button>
          </p>
        )}
        {state.kind === 'done' && state.hits.length === 0 && <p className="note">{theme ? (exhausted.current ? exploreText.none : exploreText.noneYet) : searchText.none}</p>}
      </div>

      {(hits.length > 1 || (hits.length > 0 && (seriesNote || seriesFailed))) && (
        <div className="hit-sort">
          {hits.length > 1 && (
            <SortControl
              label={searchText.sortLabel}
              value={sort}
              reversed={reversed}
              onChange={(v, r) => (setUserSort(v), setReversed(r))}
              options={HIT_SORTS}
            />
          )}
          {seriesNote && (
            <p className="note" role="status">
              {seriesSlow ? searchText.seriesSlow : searchText.seriesLoading}
            </p>
          )}
          {seriesFailed && (
            <p className="note" role="status">
              {searchText.seriesFailed}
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
                      : toggleHit(h.workId)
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
                      <small className="caps accent">{searchText.inLibrary(STATUS_LABEL[(mine ?? justAdded)!.status])}</small>
                    )}
                  </span>
                </button>
                {expanded && (
                  <HitPreview
                    hit={h}
                    added={justAdded?.status}
                    onAdd={(status, resolved, pinned, edition) => add(h, status, resolved, pinned, edition)}
                    scanned={scan?.phase === 'found' ? scan.edition : undefined}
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

      {theme && state.kind === 'done' && state.hits.length > 0 && exhausted.current && <p className="note">{exploreText.end}</p>}

      {theme && state.kind === 'done' && !exhausted.current && (
        <div className="explore-more" aria-live="polite">
          {more === 'error' && <p className="error">{exploreText.moreFailed}</p>}
          <button type="button" className="btn" disabled={more === 'loading'} onClick={() => void loadMore()}>
            {more === 'loading' ? exploreText.loadingMore : more === 'error' ? searchText.retry : exploreText.more}
          </button>
        </div>
      )}

      <p className="note manual-hint">
        {searchText.manualHint}{' '}
        <button type="button" className="link-accent" onClick={() => navigate({ name: 'manual' })}>
          {searchText.manual}
        </button>
      </p>
    </main>
  )
}
