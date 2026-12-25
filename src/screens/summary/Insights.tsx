import { useMemo, useState, type ReactNode } from 'react'
import { insightText as s } from '../../insightStrings'
import { daysBetween } from '../../lib/dates'
import { genreName } from '../../lib/genres'
import {
  GENRE_GROUP_KEYS,
  insights,
  LENGTHS,
  OLDEST_DECADE,
  previousPeriod,
  TOP_AUTHORS,
  waiting,
  type Insights as Data,
  type Timed,
} from '../../lib/insights'
import type { Book, IsoDate, Reading } from '../../lib/model'
import type { Period } from '../../lib/stats'
import { BookBars, type BookBar } from '../../ui/BookBars'
import { Section } from '../../ui/Section'
import { Link } from '../../ui/TabBar'

interface Row {
  key: string
  label: string
  books: Book[]
}

/**
 * Las barras del periodo, con las del anterior al lado si se compara: lo que solo existía antes
 * también sale (con 0 ahora).
 */
function merge(now: Row[], before: Row[] | null): BookBar[] {
  if (!before) return now
  const old = new Map(before.map((r) => [r.key, r.books]))
  const seen = new Set(now.map((r) => r.key))
  return [
    ...now.map((r) => ({ ...r, previous: old.get(r.key) ?? [] })),
    ...before.filter((r) => !seen.has(r.key)).map((r) => ({ ...r, books: [], previous: r.books })),
  ]
}

const genreRows = (d: Data): Row[] => d.genres.map((g) => ({ key: g.id, label: genreName(g.id), books: g.books }))
const groupRows = (d: Data): Row[] => GENRE_GROUP_KEYS.map((k) => ({ key: k, label: s.groups[k], books: d.groups[k] }))
const lengthRows = (d: Data): Row[] => LENGTHS.map((k) => ({ key: k, label: s.lengths[k], books: d.lengths[k] }))
const ratingRows = (d: Data): Row[] => d.ratings.map((r) => ({ key: String(r.rating), label: s.rating(r.rating), books: r.books }))
const decadeRows = (d: Data): Row[] =>
  d.decades.map((x) => ({ key: String(x.decade), label: s.decade(x.decade, OLDEST_DECADE), books: x.books }))
const authorRows = (list: Data['authors']): Row[] => list.map((a) => ({ key: a.name.toLocaleLowerCase('es'), label: a.name, books: a.books }))

/** Los primeros autores de cada periodo, con sus libros en los dos (aunque en uno no estén entre los primeros). */
function authorBars(now: Data, before: Data | null): BookBar[] {
  const top = authorRows(now.authors.slice(0, TOP_AUTHORS))
  if (!before) return top
  const current = new Map(authorRows(now.authors).map((r) => [r.key, r]))
  const old = new Map(authorRows(before.authors).map((r) => [r.key, r]))
  const keys = new Set([...top, ...authorRows(before.authors.slice(0, TOP_AUTHORS))].map((r) => r.key))
  return [...keys].map((k) => ({
    ...(current.get(k) ?? old.get(k))!,
    books: current.get(k)?.books ?? [],
    previous: old.get(k)?.books ?? [],
  }))
}

/** Un botón que despliega una lista de libros (abandonados, pendientes). */
function BookList({ books }: { books: Book[] }) {
  const [open, setOpen] = useState(false)
  if (!books.length) return null
  return (
    <>
      <button type="button" className="link-accent caps" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? s.hideBooks : s.seeBooks}
      </button>
      {open && (
        <div className="book-bars-list">
          <ul>
            {books.map((b) => (
              <li key={b.id}>
                <Link to={{ name: 'book', id: b.id }}>{b.title}</Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}

/**
 * Las estadísticas del periodo elegido (fase 4, boceto H): se comparten el selector de periodo con
 * el Resumen. Las cuentas están en src/lib/insights.ts.
 */
export function Insights({
  books,
  readings,
  period,
  today,
  label,
  previousLabel,
  compare,
  onCompare,
  first,
}: {
  books: Book[]
  readings: Map<string, Reading[]>
  period: Period
  today: IsoDate
  label: string
  /** Cómo se llama el periodo anterior; sin él, no se puede comparar. */
  previousLabel?: string
  compare: boolean
  onCompare: (v: boolean) => void
  /** Número de la primera sección. */
  first: number
}) {
  const now = useMemo(() => insights(books, readings, period, today), [books, readings, period, today])
  const before = useMemo(() => {
    const p = previousPeriod(period)
    return compare && p ? insights(books, readings, p, today) : null
  }, [books, readings, period, today, compare])
  const pending = useMemo(() => waiting(books), [books])
  // Al cambiar de periodo, las listas abiertas se cierran.
  const id = `${label}|${!!before}`
  const names = before && previousLabel ? { now: label, before: previousLabel, none: s.noneInBar } : undefined
  const old = (value: string) => names && <small className="note num">{s.before(names.before, value)}</small>
  const any = now.books.length > 0 || !!before?.books.length
  let n = first

  const section = (title: string, rows: BookBar[], extra?: { aside?: ReactNode; note?: ReactNode }) => (
    <>
      <Section n={n++} title={title} aside={extra?.aside ?? s.bars} />
      <BookBars key={id} bars={rows} compare={names} />
      {extra?.note}
    </>
  )

  const fastest = (t: Timed | null) => (t ? s.days(t.days) : '—')
  const figure = (title: string, value: string, previous: string, book?: Book) => (
    <div>
      <dt className="caps">{title}</dt>
      <dd className="num">{value}</dd>
      {book && (
        <dd className="pace-book">
          <Link to={{ name: 'book', id: book.id }}>{book.title}</Link>
        </dd>
      )}
      {names && <dd className="pace-book num">{s.before(names.before, previous)}</dd>}
    </div>
  )
  const paceValue = (v: number | null | undefined) => (v == null ? '—' : s.number(v))
  const pages = (v: number | null | undefined) => (v == null ? '—' : s.number(Math.round(v)))

  return (
    <div className="insights">
      {previousLabel && (
        <label className="compare-row">
          <span>{s.compare(previousLabel)}</span>
          <input type="checkbox" checked={compare} onChange={(e) => onCompare(e.target.checked)} />
        </label>
      )}
      {!now.books.length && <p className="empty">{s.empty}</p>}
      {names && !before!.books.length && <p className="note">{s.emptyBefore(names.before)}</p>}
      {now.undated > 0 && <p className="note">{s.undated(now.undated)}</p>}

      {any && (
        <>
          {section(s.genres, merge(genreRows(now), before && genreRows(before)), {
            note: !now.genres.length && !before?.genres.length ? <p className="note">{s.noGenres}</p> : undefined,
          })}
          <h3 className="caps insights-sub">{s.genreGroups}</h3>
          <BookBars
            key={id}
            bars={merge(groupRows(now), before && groupRows(before)).filter((r) => r.books.length || r.previous?.length)}
            compare={names}
          />
          {(now.groups.audience.length > 0 || !!before?.groups.audience.length) && <p className="note">{s.groupsNote}</p>}

          {section(s.length, merge(lengthRows(now), before && lengthRows(before)), {
            note: now.withoutPages > 0 ? <p className="note">{s.withoutPages(now.withoutPages)}</p> : undefined,
          })}

          <Section n={n++} title={s.pace} />
          {now.pace.readings || before?.pace.readings ? (
            <>
              <dl className="pace-grid">
                {figure(s.daysPerBook, paceValue(now.pace.daysPerBook), paceValue(before?.pace.daysPerBook))}
                {figure(s.pagesPerDay, pages(now.pace.pagesPerDay), pages(before?.pace.pagesPerDay))}
                {figure(s.fastest, fastest(now.pace.fastest), fastest(before?.pace.fastest ?? null), now.pace.fastest?.book)}
                {figure(s.slowest, fastest(now.pace.slowest), fastest(before?.pace.slowest ?? null), now.pace.slowest?.book)}
              </dl>
              {now.pace.readings > 0 && <p className="note">{s.paceNote(now.pace.readings)}</p>}
            </>
          ) : (
            <p className="empty">{s.noPace}</p>
          )}

          {section(s.ratings, merge(ratingRows(now), before && ratingRows(before)).sort((a, b) => Number(b.key) - Number(a.key)), {
            aside: now.average === null ? undefined : s.average(now.average),
            note: (
              <>
                {names && before!.average !== null && old(s.average(before!.average))}
                {now.unrated > 0 && <p className="note">{s.unrated(now.unrated)}</p>}
              </>
            ),
          })}

          {section(s.authors, authorBars(now, before))}

          {section(s.decades, merge(decadeRows(now), before && decadeRows(before)).sort((a, b) => Number(a.key) - Number(b.key)), {
            note: now.withoutYear > 0 ? <p className="note">{s.withoutYear(now.withoutYear)}</p> : undefined,
          })}
        </>
      )}

      <Section n={n++} title={s.abandoned} />
      <p>{now.abandoned.books.length ? s.abandonedLine(now.abandoned.books.length, now.abandoned.progress) : s.noAbandoned}</p>
      {old(s.books(before?.abandoned.books.length ?? 0))}
      <BookList key={id} books={now.abandoned.books} />

      <Section n={n++} title={s.waiting} aside={s.today} />
      {pending.length ? (
        <>
          <p>
            {s.waitingLine(pending.length)} {s.longest}{' '}
            <Link className="data-link" to={{ name: 'book', id: pending[0]!.id }}>
              {pending[0]!.title}
            </Link>
            , {s.since(daysBetween(pending[0]!.addedAt, today) - 1)}.
          </p>
          <BookList books={pending} />
        </>
      ) : (
        <p>{s.noWaiting}</p>
      )}
    </div>
  )
}
