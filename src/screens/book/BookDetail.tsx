import { useEffect, useRef, useState } from 'react'
import { useBook, useReadings } from '../../db/hooks'
import { deleteBook, restore, setStatus, updateBook } from '../../db/repo'
import { today } from '../../lib/dates'
import { changedFields, marks } from '../../lib/manual'
import { STATUSES, type Book } from '../../lib/model'
import { back, navigate } from '../../router'
import { STATUS_LABEL, t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Link } from '../../ui/TabBar'
import { Rating } from '../../ui/Rating'
import { Section } from '../../ui/Section'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import { toCheck } from '../../import/stats'
import { BookForm, editedFields } from './BookForm'
import { EditionPicker } from './EditionPicker'
import { GenreEditor } from './GenreEditor'
import { genreText } from '../../genreStrings'
import { genreName, genresOf } from '../../lib/genres'
import { Readings } from './Readings'
import { Synopsis } from './Synopsis'
import { useFlushOnHide } from '../../ui/useFlushOnHide'
import { clearPending, writePending } from '../../db/journal'
import { SeriesBooks, useSeriesBooks } from './SeriesBooks'

/** Aviso de la ficha si el libro es dudoso (de la importación) o le faltan datos, con cómo arreglarlo. */
function BookCheck({ book, onEdit, onEditions }: { book: Book; onEdit: () => void; onEditions: () => void }) {
  const { doubtful, missing } = toCheck(book)
  if (!doubtful && !missing.length) return null
  return (
    <div className="book-check" role="note">
      {doubtful && (
        <p>
          <b>{t.check.doubtfulLine}</b> {book.match?.sourceTitle && t.check.fromGoodreads(book.match.sourceTitle)}
        </p>
      )}
      {missing.length > 0 && <p>{t.check.missingLine(missing.map((m) => t.check.missing[m]))}</p>}
      <div className="actions">
        {doubtful ? (
          <>
            <button
              type="button"
              className="btn-small btn-solid"
              onClick={() => void updateBook(book.id, { match: { ...book.match!, reviewed: true } })}
            >
              {t.check.ok}
            </button>
            <button type="button" className="btn-small" onClick={() => navigate({ name: 'review' })}>
              {t.check.review}
            </button>
          </>
        ) : (
          <>
            {missing.includes('pages') && (
              <button type="button" className="btn-small btn-solid" onClick={onEdit}>
                {t.check.edit}
              </button>
            )}
            {missing.includes('cover') && (
              <button type="button" className={missing.includes('pages') ? 'btn-small' : 'btn-small btn-solid'} onClick={onEditions}>
                {t.check.changeEdition}
              </button>
            )}
            <button type="button" className="btn-small" onClick={() => void updateBook(book.id, { dataReviewed: true })}>
              {t.check.keep}
            </button>
          </>
        )}
      </div>
    </div>
  )
}

export function BookDetail({ id }: { id: string }) {
  const book = useBook(id)
  const readings = useReadings(id)
  // El libro tal como estaba al abrir «Editar» (null: sin editar).
  const [editing, setEditing] = useState<Book | null>(null)
  const [editions, setEditions] = useState(false)
  const [genres, setGenres] = useState(false)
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
          initial={editing}
          submitLabel={t.save}
          onCancel={() => setEditing(null)}
          onSubmit={async (f) => {
            const { before, patch } = editedFields(editing, f)
            const seriesChanged = 'series' in patch || 'seriesIndex' in patch
            const undo = await updateBook(book.id, {
              ...patch,
              ...(seriesChanged ? { seriesSource: 'manual' as const } : {}),
              ...marks(changedFields(before, f)),
            })
            setEditing(null)
            toast({ message: 'Datos guardados', undo: () => restore(undo) })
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

  const remove = async () => {
    const c = await deleteBook(book.id)
    toast({ message: c.message, undo: () => restore(c.undo) })
    navigate({ name: 'library' }, { replace: true })
  }

  const changeStatus = async (s: Book['status']) => {
    const c = await setStatus(book.id, s, today())
    if (c) toast({ message: c.message, undo: () => restore(c.undo) })
  }

  return (
    <main className="screen book">
      <Nav onEdit={() => setEditing(book)} />
      <h1 className="book-title">{book.title}</h1>
      <div className="book-layout">
        <aside className="book-aside">
          <div className="book-head">
            <Cover book={book} size="L" className="book-cover" eager />
            <dl className="book-data">
              <div>
                <dt className="caps">{t.book.author}</dt>
                <dd>
                  {/* Autor y saga: al tocarlos se busca por ese término. */}
                  {book.authors.length
                    ? book.authors.map((a, i) => (
                        <span key={a}>
                          {i > 0 && ', '}
                          <Link className="data-link" to={{ name: 'search', q: a }}>
                            {a}
                          </Link>
                        </span>
                      ))
                    : '—'}
                </dd>
              </div>
              {book.series && (
                <div>
                  <dt className="caps">{t.book.series}</dt>
                  <dd>
                    <Link className="data-link" to={{ name: 'search', q: book.series }}>
                      {book.series}
                    </Link>
                    {book.seriesIndex ? `, ${book.seriesIndex}` : ''}
                  </dd>
                </div>
              )}
              <div className="book-genres">
                <dt className="caps">{genreText.title}</dt>
                <dd>
                  {genresOf(book).map(genreName).join(' · ') || genreText.none}
                  <button type="button" className="link-accent caps" aria-expanded={genres} onClick={() => setGenres(!genres)}>
                    {genreText.change}
                  </button>
                </dd>
              </div>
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
          {genres && <GenreEditor book={book} onClose={() => setGenres(false)} />}
          {editions && <EditionPicker book={book} onClose={() => setEditions(false)} />}
        </aside>

        <div className="book-main">
          <BookCheck book={book} onEdit={() => setEditing(book)} onEditions={() => setEditions(true)} />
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

          {/* Quitarlo sin entrar a editar: al momento, con «Deshacer» en el aviso. */}
          <div className="book-remove">
            <button type="button" className="btn-small danger" onClick={remove}>
              {t.book.remove}
            </button>
          </div>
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

  const save = (value: string) => {
    void updateBook(book.id, { notes: value }).then(() => clearPending('notes', book.id))
  }
  const flush = (hiding = false) => {
    if (!timer.current) return
    clearTimeout(timer.current)
    timer.current = undefined
    // Al ocultarse la app, apunte síncrono por si la escritura en IndexedDB no llega a terminar.
    if (hiding) writePending({ kind: 'notes', bookId: book.id, value: latest.current })
    save(latest.current)
  }
  // Al salir de la ficha y también al ocultarse la app (cerrarla en el móvil no desmonta nada).
  useEffect(() => () => flush(), [book.id])
  useFlushOnHide(() => flush(true))
  // Si las notas cambian fuera (deshacer, una copia importada) y no hay nada pendiente, se recogen.
  useEffect(() => {
    if (!timer.current && book.notes !== latest.current) {
      latest.current = book.notes
      setText(book.notes)
    }
  }, [book.notes])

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
            save(latest.current)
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
