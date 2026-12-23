import { useMemo } from 'react'
import { yearOf } from '../../lib/dates'
import type { Book, IsoDate, Reading } from '../../lib/model'
import { summarize } from '../../lib/stats'
import { Cover } from '../../ui/Cover'
import { Link } from '../../ui/TabBar'

/** ¿Toca enseñar el aviso? Solo del 1 de diciembre al 15 de enero. */
export function noticeYear(today: IsoDate): number | null {
  const md = today.slice(5)
  if (md >= '12-01') return yearOf(today)
  if (md <= '01-15') return yearOf(today) - 1
  return null
}

/**
 * Aviso del resumen anual en la Biblioteca (de la dirección C del boceto):
 * solo del 1 de diciembre al 15 de enero. El resto del año, el resumen sigue
 * en la pestaña Resumen.
 */
export function YearNotice({ books, readings, today }: { books: Book[]; readings: Map<string, Reading[]>; today: IsoDate }) {
  const year = noticeYear(today)
  const s = useMemo(() => (year ? summarize(books, readings, { kind: 'year', year }, today) : null), [books, readings, year, today])
  if (!year || !s || !s.books) return null
  const january = today.slice(5, 7) === '01'
  const covers = [...s.favorites, ...[...s.entries].reverse().map((e) => e.book)]
    .filter((b, i, all) => all.findIndex((x) => x.id === b.id) === i)
    .slice(0, 3)
  return (
    <Link to={{ name: 'summary' }} className="year-notice">
      <div>
        <small className="caps">
          {january ? 'Tu año, completo' : 'Ya disponible'} · {year}
        </small>
        <b>
          Tu año
          <br />
          en libros
        </b>
        <p className="num">
          {s.books.toLocaleString('es-ES')} {s.books === 1 ? 'libro' : 'libros'} · {s.pages.toLocaleString('es-ES')} páginas
        </p>
        {!january && <p className="year-notice-hint">Se completa el 31 de diciembre</p>}
      </div>
      <div className="year-notice-covers" aria-hidden="true">
        {covers.map((b) => (
          <Cover key={b.id} book={{ title: b.title, authors: b.authors, coverId: b.coverId }} />
        ))}
      </div>
      <span className="year-notice-arrow" aria-hidden="true">
        →
      </span>
    </Link>
  )
}
