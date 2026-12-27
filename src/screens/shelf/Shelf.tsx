import { memo, useMemo, useState } from 'react'
import { normalize } from '../../catalog/text'
import { missingData, needsReview } from '../../import/stats'
import { useBooks, useReadingsByBook } from '../../db/hooks'
import type { Book, Reading, Status } from '../../lib/model'
import { back } from '../../router'
import { STATUS_PLURAL, t } from '../../strings'
import { Cover, coverLabel } from '../../ui/Cover'
import { Icon } from '../../ui/Icon'
import { useIncremental } from '../../ui/useIncremental'
import { ratingText } from '../../lib/rating'
import { SortControl, type SortOption } from '../../ui/SortControl'
import { Link } from '../../ui/TabBar'
import { genreText } from '../../genreStrings'
import { authorsAndGenre, GENRES, genresOf, type GenreId } from '../../lib/genres'

type Sort = keyof typeof t.shelf.sorts

/** La fecha que ordena cada estante: la de fin en Leídos y Abandonados, la de inicio en Leyendo y la de alta en Pendientes. */
function dateOf(book: Book, readings: Reading[] | undefined): string {
  const rs = readings ?? []
  if (book.status === 'read' || book.status === 'abandoned')
    return (
      rs
        .map((r) => r.end ?? '')
        .sort()
        .at(-1) || book.addedAt
    )
  if (book.status === 'reading') return rs.find((r) => r.result === 'ongoing')?.start ?? book.addedAt
  return book.addedAt
}

const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })

/** `reversed`: al revés de lo normal (la fecha, de más reciente a más antiguo; la nota, de mayor a menor; el resto, ascendente). */
export function sortBooks(books: Book[], sort: Sort, readings: Map<string, Reading[]>, reversed = false): Book[] {
  const sign = reversed ? -1 : 1
  const by = {
    added: (a: Book, b: Book) => sign * dateOf(b, readings.get(b.id)).localeCompare(dateOf(a, readings.get(a.id))),
    title: (a: Book, b: Book) => sign * collator.compare(a.title, b.title),
    author: (a: Book, b: Book) => sign * (collator.compare(surnameKey(a), surnameKey(b)) || collator.compare(a.title, b.title)),
    // De mayor a menor nota; los que no tienen nota, siempre al final.
    rating: (a: Book, b: Book) =>
      Number(!a.rating) - Number(!b.rating) || sign * (b.rating - a.rating) || collator.compare(a.title, b.title),
    // Por saga y número; los libros sin saga, siempre al final, por título.
    series: (a: Book, b: Book) =>
      Number(!a.series) - Number(!b.series) ||
      sign *
        (collator.compare(a.series ?? '', b.series ?? '') ||
          (Number(a.seriesIndex) || 0) - (Number(b.seriesIndex) || 0) ||
          collator.compare(a.title, b.title)),
  }[sort]
  return [...books].sort(by)
}

const SHELF_SORTS: SortOption<Sort>[] = [
  { value: 'added', label: t.shelf.sorts.added, dir: 'desc', says: t.sortSays.date },
  { value: 'title', label: t.shelf.sorts.title, dir: 'asc', says: t.sortSays.alpha },
  { value: 'author', label: t.shelf.sorts.author, dir: 'asc', says: t.sortSays.alpha },
  { value: 'series', label: t.shelf.sorts.series, dir: 'asc', says: t.sortSays.series },
  { value: 'rating', label: t.shelf.sorts.rating, dir: 'desc', says: t.sortSays.rating },
]

const surnameKey = (b: Book) => {
  const name = b.authors[0] ?? ''
  const parts = name.trim().split(/\s+/)
  return `${parts.at(-1) ?? ''} ${name}`
}

/**
 * Saga y aviso («Dudoso», «Faltan datos») en una sola línea: así todas las
 * filas miden lo mismo (antes el aviso añadía una línea y la fila crecía).
 */
function ShelfMeta({ book: b }: { book: Book }) {
  const tag = needsReview(b) ? t.check.tagDoubtful : missingData(b).length ? t.check.tagIncomplete : null
  if (!b.series && !tag) return null
  return (
    <small className="caps book-item-meta">
      {b.series && `${b.series}${b.seriesIndex ? ` · ${b.seriesIndex}` : ''}`}
      {tag && (
        <span className="check-tag">
          {b.series ? ' · ' : ''}
          {tag}
        </span>
      )}
    </small>
  )
}

const ShelfRow = memo(function ShelfRow({ book: b }: { book: Book }) {
  return (
    <li>
      <Link to={{ name: 'book', id: b.id }} className="book-item">
        <Cover book={b} className="book-item-cover" />
        <span className="book-item-text">
          <b>{b.title}</b>
          <small>{authorsAndGenre(b)}</small>
          <ShelfMeta book={b} />
        </span>
        {b.rating > 0 && (
          <span className="book-item-rating num" aria-label={ratingText(b.rating)}>
            {b.rating}
          </span>
        )}
      </Link>
    </li>
  )
})

interface ShelfState {
  filter: string
  sort: Sort
  reversed: boolean
  genre: GenreId | null
}
const shelfState = new Map<Status, ShelfState>()

type ShelfView = 'list' | 'grid'
const VIEW_KEY = 'incipit.shelfView'

/** Vista de los estantes (lista o cuadrícula), recordada en este dispositivo. */
function useShelfView(): [ShelfView, (v: ShelfView) => void] {
  const [view, setView] = useState<ShelfView>(() => (localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'))
  return [
    view,
    (v) => {
      localStorage.setItem(VIEW_KEY, v)
      setView(v)
    },
  ]
}

export function Shelf({ status }: { status: Status }) {
  const books = useBooks()
  const readings = useReadingsByBook()
  // Filtro y orden de cada estante, recordados mientras la app esté abierta: al volver de una ficha siguen igual.
  const saved = shelfState.get(status)
  const [filter, setFilterRaw] = useState(saved?.filter ?? '')
  const [sort, setSortRaw] = useState<Sort>(saved?.sort ?? 'added')
  const [reversed, setReversedRaw] = useState(saved?.reversed ?? false)
  const [genre, setGenreRaw] = useState<GenreId | null>(saved?.genre ?? null)
  const setFilter = (v: string) => {
    setFilterRaw(v)
    shelfState.set(status, { filter: v, sort, reversed, genre })
  }
  const setGenre = (v: GenreId | null) => {
    setGenreRaw(v)
    shelfState.set(status, { filter, sort, reversed, genre: v })
  }
  const setOrder = (v: Sort, r: boolean) => {
    setSortRaw(v)
    setReversedRaw(r)
    shelfState.set(status, { filter, sort: v, reversed: r, genre })
  }
  const [view, setView] = useShelfView()

  // Solo los géneros que hay en el estante, cada uno con cuántos libros lo tienen (no solo de principal).
  const chips = useMemo(() => {
    const inShelf = (books ?? []).filter((b) => b.status === status).map(genresOf)
    return GENRES.map((g) => ({ ...g, count: inShelf.filter((ids) => ids.includes(g.id)).length })).filter((g) => g.count)
  }, [books, status])
  // Si el elegido ya no está en el estante, se ven todos.
  const active = chips.some((g) => g.id === genre) ? genre : null

  const list = useMemo(() => {
    if (!books || !readings) return []
    const q = normalize(filter)
    const inShelf = books.filter((b) => b.status === status && (!active || genresOf(b).includes(active)))
    const filtered = q ? inShelf.filter((b) => normalize(`${b.title} ${b.authors.join(' ')} ${b.series ?? ''}`).includes(q)) : inShelf
    return sortBooks(filtered, sort, readings, reversed)
  }, [books, readings, status, filter, sort, reversed, active])

  const total = books?.filter((b) => b.status === status).length ?? 0
  // Las listas largas se pintan por tandas (vuelven al principio al cambiar el filtro, el orden o la vista).
  const { count, sentinel, more } = useIncremental(list.length, `${status}|${filter}|${sort}|${reversed}|${view}|${active}`)
  const visible = list.slice(0, count)

  return (
    <main className="screen">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'library' })}>
          ← {t.tabs.library}
        </button>
        <span className="num">{t.shelf.count(total)}</span>
      </nav>
      <h1 className="page-title">{STATUS_PLURAL[status]}</h1>
      <div className="shelf-tools">
        <input
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t.shelf.filterPlaceholder}
          aria-label={t.shelf.filter}
        />
        <div className="shelf-sortbar">
          <SortControl label={t.shelf.sort} value={sort} reversed={reversed} onChange={setOrder} options={SHELF_SORTS} />
          {/* Lista o cuadrícula (solo portadas, con la nota en una esquina). */}
          <button
            type="button"
            className="view-toggle"
            aria-label={view === 'list' ? t.shelf.showGrid : t.shelf.showList}
            title={view === 'list' ? t.shelf.showGrid : t.shelf.showList}
            onClick={() => setView(view === 'list' ? 'grid' : 'list')}
          >
            <Icon name={view === 'list' ? 'grid' : 'list'} size={18} />
          </button>
        </div>
      </div>
      {chips.length > 0 && (
        <div className="chips shelf-genres" role="group" aria-label={genreText.one}>
          <button type="button" className="chip" aria-pressed={!active} onClick={() => setGenre(null)}>
            {genreText.all(total)}
          </button>
          {chips.map((g) => (
            <button key={g.id} type="button" className="chip" aria-pressed={active === g.id} onClick={() => setGenre(active === g.id ? null : g.id)}>
              {genreText.chip(g.name, g.count)}
            </button>
          ))}
        </div>
      )}
      {books && list.length === 0 && <p className="empty">{total ? t.shelf.noMatches : t.shelf.empty}</p>}
      {view === 'grid' ? (
        <ul className="cover-grid shelf-grid">
          {visible.map((b) => (
            <li key={b.id}>
              <Link to={{ name: 'book', id: b.id }} aria-label={coverLabel(b, b.rating > 0 ? ratingText(b.rating) : undefined)}>
                <Cover book={b} />{' '}
                {b.rating > 0 && (
                  <span className="cover-rating num" aria-hidden="true">
                    {b.rating}
                  </span>
                )}
              </Link>
            </li>
          ))}
          {more && <li ref={sentinel} className="list-sentinel" aria-hidden="true" />}
        </ul>
      ) : (
        <ul className="book-list">
          {visible.map((b) => (
            <ShelfRow key={b.id} book={b} />
          ))}
          {more && <li ref={sentinel} className="list-sentinel" aria-hidden="true" />}
        </ul>
      )}
    </main>
  )
}
