import { useState } from 'react'
import type { Book } from '../lib/model'
import { Link } from './TabBar'

export interface BookBar {
  key: string
  label: string
  books: Book[]
  /** Los del periodo anterior, al comparar. */
  previous?: Book[]
}

const n = (x: number) => x.toLocaleString('es-ES')

function Titles({ books, empty }: { books: Book[]; empty: string }) {
  if (!books.length) return <p>{empty}</p>
  return (
    <ul>
      {books.map((book) => (
        <li key={book.id}>
          <Link to={{ name: 'book', id: book.id }}>{book.title}</Link>
        </li>
      ))}
    </ul>
  )
}

/**
 * Barras horizontales con su cifra; tocar una lista sus libros (y otra vez, la cierra). Con
 * `compare`, cada una lleva debajo la del periodo anterior: más fina, rayada y con su cifra escrita,
 * para que se entienda sin color.
 */
export function BookBars({ bars, compare }: { bars: BookBar[]; compare?: { now: string; before: string; none: string } }) {
  const [open, setOpen] = useState<string | null>(null)
  const top = Math.max(0, ...bars.map((b) => b.books.length))
  const max = Math.max(1, top, ...(compare ? bars.map((b) => b.previous?.length ?? 0) : []))
  const width = (books: Book[]) => ({ width: `${(books.length / max) * 100}%` })
  return (
    <ul className="book-bars">
      {bars.map((b) => {
        const previous = b.previous ?? []
        return (
          <li key={b.key}>
            <button
              type="button"
              aria-expanded={open === b.key}
              onClick={() => setOpen(open === b.key ? null : b.key)}
            >
              <span>{b.label}</span>
              <span className="book-bars-track" aria-hidden="true">
                <i className={top && b.books.length === top ? 'book-bars-most' : ''} style={width(b.books)} />
                {compare && <em style={width(previous)} />}
              </span>
              <span className="num">
                {n(b.books.length)}
                {compare && <span className="visually-hidden"> en {compare.now}, </span>}
              </span>
              {compare && (
                <small className="num">
                  {compare.before}: {n(previous.length)}
                </small>
              )}
            </button>
            {open === b.key && (
              <div className="book-bars-list">
                {compare ? (
                  <>
                    <p className="caps">{compare.now}</p>
                    <Titles books={b.books} empty={compare.none} />
                    <p className="caps">{compare.before}</p>
                    <Titles books={previous} empty={compare.none} />
                  </>
                ) : (
                  <Titles books={b.books} empty="" />
                )}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
