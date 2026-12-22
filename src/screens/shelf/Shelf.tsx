import { useMemo, useState } from 'react'
import { normalize } from '../../catalog/text'
import { missingData, needsReview } from '../../import/stats'
import { useBooks, useReadingsByBook } from '../../db/hooks'
import type { Book, Reading, Status } from '../../lib/model'
import { back } from '../../router'
import { STATUS_PLURAL, t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { ratingText } from '../../lib/rating'
import { Segmented } from '../../ui/Segmented'
import { Link } from '../../ui/TabBar'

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

export function sortBooks(books: Book[], sort: Sort, readings: Map<string, Reading[]>): Book[] {
  const by = {
    added: (a: Book, b: Book) => dateOf(b, readings.get(b.id)).localeCompare(dateOf(a, readings.get(a.id))),
    title: (a: Book, b: Book) => collator.compare(a.title, b.title),
    author: (a: Book, b: Book) => collator.compare(surnameKey(a), surnameKey(b)) || collator.compare(a.title, b.title),
    // Por saga y número; los libros sin saga, al final, por título.
    series: (a: Book, b: Book) =>
      Number(!a.series) - Number(!b.series) ||
      collator.compare(a.series ?? '', b.series ?? '') ||
      (Number(a.seriesIndex) || 0) - (Number(b.seriesIndex) || 0) ||
      collator.compare(a.title, b.title),
  }[sort]
  return [...books].sort(by)
}

const surnameKey = (b: Book) => {
  const name = b.authors[0] ?? ''
  const parts = name.trim().split(/\s+/)
  return `${parts.at(-1) ?? ''} ${name}`
}

export function Shelf({ status }: { status: Status }) {
  const books = useBooks()
  const readings = useReadingsByBook()
  const [filter, setFilter] = useState('')
  const [sort, setSort] = useState<Sort>('added')

  const list = useMemo(() => {
    if (!books || !readings) return []
    const q = normalize(filter)
    const inShelf = books.filter((b) => b.status === status)
    const filtered = q ? inShelf.filter((b) => normalize(`${b.title} ${b.authors.join(' ')} ${b.series ?? ''}`).includes(q)) : inShelf
    return sortBooks(filtered, sort, readings)
  }, [books, readings, status, filter, sort])

  const total = books?.filter((b) => b.status === status).length ?? 0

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
        <Segmented
          label={t.shelf.sort}
          value={sort}
          onChange={setSort}
          options={(Object.keys(t.shelf.sorts) as Sort[]).map((k) => ({ value: k, label: t.shelf.sorts[k] }))}
        />
      </div>
      {books && list.length === 0 && <p className="empty">{total ? t.shelf.noMatches : t.shelf.empty}</p>}
      <ul className="book-list">
        {list.map((b) => (
          <li key={b.id}>
            <Link to={{ name: 'book', id: b.id }} className="book-item">
              <Cover book={b} className="book-item-cover" />
              <span className="book-item-text">
                <b>{b.title}</b>
                <small>{b.authors.join(', ')}</small>
                {b.series && (
                  <small className="caps">
                    {b.series}
                    {b.seriesIndex ? ` · ${b.seriesIndex}` : ''}
                  </small>
                )}
                {needsReview(b) ? (
                  <small className="check-tag caps">{t.check.tagDoubtful}</small>
                ) : (
                  missingData(b).length > 0 && <small className="check-tag caps">{t.check.tagIncomplete}</small>
                )}
              </span>
              {b.rating > 0 && (
                <span className="book-item-rating num" aria-label={ratingText(b.rating)}>
                  {b.rating}
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  )
}
