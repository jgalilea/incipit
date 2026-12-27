import { useEffect, useMemo, useState } from 'react'
import { useBooks, useReadingsByBook, useSettings } from '../../db/hooks'
import { formatDateDots, today, yearOf } from '../../lib/dates'
import { STATUSES, type Book, type Reading } from '../../lib/model'
import { openReading } from '../../lib/readings'
import { navigate } from '../../router'
import { STATUS_PLURAL, t } from '../../strings'
import { Cover, coverLabel } from '../../ui/Cover'
import { Icon } from '../../ui/Icon'
import { Section } from '../../ui/Section'
import { Link } from '../../ui/TabBar'
import { useIncremental } from '../../ui/useIncremental'
import { ImportProgress } from '../import/ImportProgress'
import { FinishedRow, ReadingRow } from './ReadingRow'
import { YearNotice } from './YearNotice'
import { SyncMark } from '../../ui/SyncMark'
import { CheckNotice } from './CheckNotice'

// El recordatorio de copia se carga aparte (el arranque tiene presupuesto); si no llega, no sale.
const loadBackupNotice = () => import('./BackupNotice').then((m) => m.default)

/** Leídos de un año: cada lectura cuenta en el año en que termina. Orden por fecha de fin. */
export function readInYear(books: Book[], readings: Map<string, Reading[]>, year: number): { book: Book; end: string }[] {
  const out: { book: Book; end: string }[] = []
  for (const book of books) {
    const ends = (readings.get(book.id) ?? []).filter((r) => r.result === 'finished' && r.end && yearOf(r.end) === year).map((r) => r.end!)
    if (ends.length) out.push({ book, end: ends.sort().at(-1)! })
  }
  return out.sort((a, b) => a.end.localeCompare(b.end))
}

export function Library() {
  const books = useBooks()
  const readings = useReadingsByBook()
  const settings = useSettings()
  const [editing, setEditing] = useState<string | null>(null)
  // Libros terminados con «Lo terminé» en esta visita: siguen en la lista hasta pulsar «Hecho».
  const [finished, setFinished] = useState<string[]>([])
  const now = today()
  const year = yearOf(now)
  const [BackupNotice, setBackupNotice] = useState<Awaited<ReturnType<typeof loadBackupNotice>> | null>(null)
  const hasBooks = !!books?.length
  useEffect(() => {
    if (hasBooks) void loadBackupNotice().then((C) => setBackupNotice(() => C)).catch(() => undefined)
  }, [hasBooks])

  useEffect(() => {
    if (!editing) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setEditing(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing])

  const reading = useMemo(
    () =>
      (books ?? [])
        .filter((b) => b.status === 'reading' || finished.includes(b.id))
        .sort((a, b) => {
          const ra = openReading(readings?.get(a.id) ?? [])?.start ?? ''
          const rb = openReading(readings?.get(b.id) ?? [])?.start ?? ''
          return rb.localeCompare(ra) || a.title.localeCompare(b.title, 'es')
        }),
    [books, readings, finished],
  )

  const counts = useMemo(() => {
    const c = { reading: 0, toRead: 0, read: 0, abandoned: 0 }
    for (const b of books ?? []) c[b.status]++
    return c
  }, [books])

  const thisYear = useMemo(() => (books && readings ? readInYear(books, readings, year) : []), [books, readings, year])
  // Sus portadas, por tandas: en un año de muchas lecturas (o recién importado) son cientos.
  const grid = useIncremental(thisYear.length, `biblioteca|${year}`)

  if (!books || !readings) return <main className="screen" aria-busy="true" />

  return (
    <main className="screen library">
      <header className="top">
        <h1>{t.app}</h1>
        <span className="top-date caps num">
          {formatDateDots(now)}
          <SyncMark />
        </span>
        <button type="button" className="icon-btn" aria-label={t.library.search} onClick={() => navigate({ name: 'search' })}>
          <Icon name="search" size={22} />
        </button>
        <button type="button" className="icon-btn" aria-label={t.library.settings} onClick={() => navigate({ name: 'settings' })}>
          <Icon name="settings" size={22} />
        </button>
      </header>

      <ImportProgress />

      {books.length === 0 ? (
        <section className="empty-library">
          <Section n={1} title={t.library.reading} />
          <p className="lead">{t.library.empty}</p>
          <div className="actions">
            <button type="button" className="btn btn-solid" onClick={() => navigate({ name: 'search' })}>
              {t.library.searchCta}
            </button>
            <button type="button" className="btn" onClick={() => navigate({ name: 'import' })}>
              {t.library.importCta}
            </button>
          </div>
        </section>
      ) : (
        <div className="library-cols">
          <div className="library-main">
            <Section n={1} title={t.library.reading} />
            {reading.length === 0 && <p className="empty">{t.library.notReading}</p>}
            {reading.map((b) =>
              finished.includes(b.id) ? (
                <FinishedRow key={b.id} book={b} onDone={() => setFinished((f) => f.filter((x) => x !== b.id))} />
              ) : (
                <ReadingRow
                  key={b.id}
                  book={b}
                  reading={openReading(readings.get(b.id) ?? [])}
                  defaultUnit={settings.defaultUnit}
                  editing={editing === b.id}
                  onEdit={(open) => setEditing(open ? b.id : null)}
                  onFinished={() => setFinished((f) => [...f, b.id])}
                />
              ),
            )}

            {BackupNotice && <BackupNotice books={books.length} />}
            <YearNotice books={books} readings={readings} today={now} />
            <CheckNotice books={books} />

            <Section n={2} title={t.library.shelves} aside={books.length.toLocaleString('es-ES')} />
            <ul className="shelves">
              {STATUSES.map((s) => (
                <li key={s}>
                  <Link to={{ name: 'shelf', status: s }} className={`shelf-row${s === 'reading' ? ' active' : ''}`}>
                    <i>
                      <Icon name={s} size={17} />
                    </i>
                    <span>{STATUS_PLURAL[s]}</span>
                    <b className="num">{counts[s].toLocaleString('es-ES')}</b>
                    <span className="chev">
                      <Icon name="chevron" size={14} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="library-side">
            <Section n={3} title={t.library.readIn(year)} aside={thisYear.length} />
            {thisYear.length === 0 ? (
              <p className="empty">{t.library.noneThisYear}</p>
            ) : (
              <ul className="cover-grid">
                {thisYear.slice(0, grid.count).map(({ book }) => (
                  <li key={book.id}>
                    <Link to={{ name: 'book', id: book.id }} aria-label={coverLabel(book)}>
                      <Cover book={book} />
                    </Link>
                  </li>
                ))}
                {grid.more && <li ref={grid.sentinel} className="list-sentinel" aria-hidden="true" />}
              </ul>
            )}
          </div>
        </div>
      )}
    </main>
  )
}
