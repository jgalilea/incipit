import { useMemo } from 'react'
import { useBooks, useReadingsByBook } from '../../db/hooks'
import { today, yearOf } from '../../lib/dates'
import { t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Section } from '../../ui/Section'
import { Link } from '../../ui/TabBar'
import { readInYear } from '../library/Library'

/**
 * Pantalla provisional del resumen: las cifras básicas del año en curso.
 * El resumen completo (páginas por mes, países, favorito, imagen para
 * compartir) es la fase 2.
 */
export function Summary() {
  const books = useBooks()
  const readings = useReadingsByBook()
  const year = yearOf(today())

  const data = useMemo(() => {
    if (!books || !readings) return null
    const read = readInYear(books, readings, year)
    const rated = read.filter((x) => x.book.rating > 0)
    const rereads = read.filter(({ book }) => (readings.get(book.id) ?? []).filter((r) => r.result === 'finished').length > 1).length
    return {
      read,
      pages: read.reduce((s, x) => s + (x.book.pages ?? 0), 0),
      average: rated.length ? rated.reduce((s, x) => s + x.book.rating, 0) / rated.length : null,
      rereads,
    }
  }, [books, readings, year])

  if (!data) return <main className="screen" aria-busy="true" />

  return (
    <main className="screen summary">
      <h1 className="page-title">{t.summary.title}</h1>
      <Section n={1} title={`Tu ${year}`} />
      <div className="summary-hero">
        <b className="num">{data.read.length}</b>
        <span className="caps">{t.summary.books}</span>
      </div>
      <dl className="facts">
        <div>
          <dt className="caps">{t.summary.pages}</dt>
          <dd className="num">{data.pages.toLocaleString('es-ES')}</dd>
        </div>
        <div>
          <dt className="caps">{t.summary.average}</dt>
          <dd className="num">{data.average === null ? '—' : data.average.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</dd>
        </div>
        <div>
          <dt className="caps">{t.summary.rereads}</dt>
          <dd className="num">{data.rereads}</dd>
        </div>
      </dl>
      {data.read.length > 0 && (
        <ul className="cover-grid">
          {data.read.map(({ book }) => (
            <li key={book.id}>
              <Link to={{ name: 'book', id: book.id }} aria-label={book.title}>
                <Cover book={book} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="note">{t.summary.provisional}</p>
    </main>
  )
}
