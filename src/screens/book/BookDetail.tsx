import { useEffect, useRef, useState } from 'react'
import { useBook, useReadings } from '../../db/hooks'
import { deleteBook, restore, setStatus, updateBook } from '../../db/repo'
import { today } from '../../lib/dates'
import { STATUSES, type Book } from '../../lib/model'
import { back, navigate } from '../../router'
import { STATUS_LABEL, t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Rating } from '../../ui/Rating'
import { Section } from '../../ui/Section'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import { BookForm } from './BookForm'
import { EditionPicker } from './EditionPicker'
import { Readings } from './Readings'
import { Synopsis } from './Synopsis'
import { SeriesBooks, useSeriesBooks } from './SeriesBooks'

export function BookDetail({ id }: { id: string }) {
  const book = useBook(id)
  const readings = useReadings(id)
  const [editing, setEditing] = useState(false)
  const [editions, setEditions] = useState(false)
  const toast = useToast()
  const siblings = useSeriesBooks(book ?? ({ id: '' } as Book))

  if (book === undefined || readings === undefined) return <main className="screen" aria-busy="true" />
  if (book === null) {
    return (
      <main className="screen">
        <Nav />
        <p className="empty">{t.book.notFound}</p>
      </main>
    )
  }

  if (editing) {
    return (
      <main className="screen">
        <h1 className="page-title">{t.edit.title}</h1>
        <BookForm
          initial={book}
          submitLabel={t.save}
          onCancel={() => setEditing(false)}
          onSubmit={async (f) => {
            const seriesChanged = (f.series ?? '') !== (book.series ?? '') || (f.seriesIndex ?? '') !== (book.seriesIndex ?? '')
            const undo = await updateBook(book.id, seriesChanged ? { ...f, seriesSource: 'manual' } : f)
            setEditing(false)
            toast({ message: 'Datos guardados', undo: () => restore({ book: undo.book, readings: undo.readings }) })
          }}
        >
          <div className="wide">
            <button
              type="button"
              className="btn-small danger"
              onClick={async () => {
                const c = await deleteBook(book.id)
                toast({ message: c.message, undo: () => restore(c.undo) })
                navigate({ name: 'library' }, { replace: true })
              }}
            >
              {t.book.deleteBook}
            </button>
          </div>
        </BookForm>
      </main>
    )
  }

  const changeStatus = async (s: Book['status']) => {
    const c = await setStatus(book.id, s, today())
    if (c) toast({ message: c.message, undo: () => restore(c.undo) })
  }

  return (
    <main className="screen book">
      <Nav onEdit={() => setEditing(true)} />
      <h1 className="book-title">{book.title}</h1>
      <div className="book-layout">
        <aside className="book-aside">
          <div className="book-head">
            <Cover book={book} size="L" className="book-cover" eager />
            <dl className="book-data">
              <div>
                <dt className="caps">{t.book.author}</dt>
                <dd>{book.authors.join(', ') || '—'}</dd>
              </div>
              {book.series && (
                <div>
                  <dt className="caps">{t.book.series}</dt>
                  <dd>
                    {book.series}
                    {book.seriesIndex ? `, ${book.seriesIndex}` : ''}
                  </dd>
                </div>
              )}
              {(book.publisher || book.year) && (
                <div>
                  <dt className="caps">{t.book.edition}</dt>
                  <dd>{[book.publisher, book.year].filter(Boolean).join(', ')}</dd>
                </div>
              )}
              {book.pages && (
                <div>
                  <dt className="caps">{t.book.pages}</dt>
                  <dd className="num">{book.pages.toLocaleString('es-ES')}</dd>
                </div>
              )}
              {book.workId && (
                <div>
                  <dd>
                    <button type="button" className="link-accent caps" aria-expanded={editions} onClick={() => setEditions(!editions)}>
                      {t.book.changeEdition}
                    </button>
                    {book.editionPinned && <small className="pinned">{t.book.pinned}</small>}
                  </dd>
                </div>
              )}
            </dl>
          </div>
          {editions && <EditionPicker book={book} onClose={() => setEditions(false)} />}
        </aside>

        <div className="book-main">
          <Section n={1} title={t.book.status} as="h2" />
          <Segmented
            variant="wide"
            label={t.book.status}
            value={book.status}
            onChange={changeStatus}
            options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          />

          <Section n={2} title={t.book.rating} aside={t.book.ratingHint} />
          <div className="book-rating">
            <b className="book-rating-n num" aria-hidden="true">
              {book.rating || '–'}
            </b>
            <Rating value={book.rating} removable onChange={(v) => void updateBook(book.id, { rating: v })} />
          </div>

          <Section n={3} title={t.book.readings} aside={readings.length} />
          <Readings book={book} readings={readings} />

          <Section n={4} title={t.book.notes} aside={t.book.private} />
          <Notes book={book} />

          <Section n={5} title={t.book.synopsis} />
          <Synopsis workId={book.workId} />

        {siblings.length > 0 && (
          <>
            <Section n={6} title={t.book.otherInSeries} aside={book.series} />
            <SeriesBooks books={siblings} />
          </>
        )}
        </div>
      </div>
    </main>
  )
}

function Nav({ onEdit }: { onEdit?: () => void }) {
  return (
    <nav className="subnav caps">
      <button type="button" className="link" onClick={() => back({ name: 'library' })}>
        ← {t.tabs.library}
      </button>
      {onEdit && (
        <button type="button" className="link" onClick={onEdit}>
          {t.book.edit}
        </button>
      )}
    </nav>
  )
}

/** Notas privadas: se guardan solas mientras se escribe. */
function Notes({ book }: { book: Book }) {
  const [text, setText] = useState(book.notes)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const latest = useRef(text)

  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current)
        void updateBook(book.id, { notes: latest.current })
      }
    },
    [book.id],
  )

  return (
    <div className="notes">
      <textarea
        value={text}
        placeholder={t.book.notesPlaceholder}
        aria-label={t.book.notes}
        rows={Math.max(3, text.split('\n').length + 1)}
        onChange={(e) => {
          setText(e.target.value)
          latest.current = e.target.value
          clearTimeout(timer.current)
          timer.current = setTimeout(() => {
            timer.current = undefined
            void updateBook(book.id, { notes: latest.current })
          }, 600)
        }}
      />
      {book.imported?.review && (
        <div className="imported">
          <p className="caps">{t.book.importedReview}</p>
          <p className="prose">{book.imported.review}</p>
        </div>
      )}
      {book.imported?.privateNotes && (
        <div className="imported">
          <p className="caps">{t.book.importedNotes}</p>
          <p className="prose">{book.imported.privateNotes}</p>
        </div>
      )}
    </div>
  )
}
