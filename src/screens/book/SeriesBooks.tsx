import { normalize } from '../../catalog/text'
import { useBooks } from '../../db/hooks'
import type { Book } from '../../lib/model'
import { STATUS_LABEL } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Link } from '../../ui/TabBar'

/** Los otros tomos de la saga que hay en la biblioteca, por orden. */
export function useSeriesBooks(book: Book): Book[] {
  const books = useBooks() ?? []
  if (!book.series) return []
  const key = normalize(book.series)
  return books
    .filter((b) => b.id !== book.id && b.series && normalize(b.series) === key)
    .sort((a, b) => (Number(a.seriesIndex) || 999) - (Number(b.seriesIndex) || 999) || a.title.localeCompare(b.title, 'es'))
}

export function SeriesBooks({ books }: { books: Book[] }) {
  return (
    <ul className="series-books">
      {books.map((b) => (
        <li key={b.id}>
          <Link to={{ name: 'book', id: b.id }} className="book-item">
            <Cover book={b} className="book-item-cover" />
            <span className="book-item-text">
              <b>
                {b.seriesIndex && <span className="series-n num">{b.seriesIndex}</span>}
                {b.title}
              </b>
              <small className="caps">{STATUS_LABEL[b.status]}</small>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
