import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useFlushOnHide } from '../../ui/useFlushOnHide'
import { clearPending, writePending } from '../../db/journal'
import { finishBook, restore, setProgress, updateBook } from '../../db/repo'
import { formatDayMonth, today } from '../../lib/dates'
import type { Book, ProgressUnit, Reading } from '../../lib/model'
import { clampFraction, currentFraction, effectiveUnit, fromInput, pageOf, percentOf, step } from '../../lib/progress'
import { authorsAndGenre } from '../../lib/genres'
import { t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Rating } from '../../ui/Rating'
import { Segmented } from '../../ui/Segmented'
import { Link } from '../../ui/TabBar'
import { useToast } from '../../ui/Toast'

/**
 * Fila de «Leyendo ahora» con el editor rápido de progreso: se anota por
 * dónde vas sin abrir el libro (arrastrar, ±5 % o ±10 páginas, o escribir la
 * cifra). Se guarda solo. «Lo terminé» lo pasa a Leídos y pide la puntuación
 * en la misma fila.
 */
export function ReadingRow({
  book,
  reading,
  defaultUnit,
  editing,
  onEdit,
  onFinished,
}: {
  book: Book
  reading: Reading | undefined
  defaultUnit: ProgressUnit
  editing: boolean
  onEdit: (open: boolean) => void
  onFinished: () => void
}) {
  const toast = useToast()
  const stored = currentFraction(reading)
  const [fraction, setFraction] = useState(stored)
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined)
  const dragging = useRef(false)
  const latest = useRef(stored)
  const pages = book.pages
  const unit = effectiveUnit(book.progressUnit, defaultUnit, pages)
  const pct = percentOf(fraction)
  const page = pages ? pageOf(fraction, pages) : undefined

  // Si el progreso cambia fuera (otra pestaña, deshacer), se recoge.
  useEffect(() => {
    if (!dragging.current && !pending.current) setFraction(stored)
  }, [stored])

  const commit = (f: number, delay = 0) => {
    clearTimeout(pending.current)
    pending.current = setTimeout(() => {
      pending.current = undefined
      void setProgress(book.id, f, today())
    }, delay)
  }

  const update = (f: number, delay = 0) => {
    const c = clampFraction(f)
    latest.current = c
    setFraction(c)
    commit(c, delay)
  }

  // Al desmontar (cambiar de pantalla) y al ocultarse la app, se guarda lo pendiente sin esperar.
  const flush = (hiding = false) => {
    if (!pending.current) return
    clearTimeout(pending.current)
    pending.current = undefined
    const date = today()
    // Al ocultarse la app, apunte síncrono por si la escritura en IndexedDB no llega a terminar.
    if (hiding) writePending({ kind: 'progress', bookId: book.id, value: latest.current, date })
    void setProgress(book.id, latest.current, date).then(() => clearPending('progress', book.id))
  }
  useEffect(() => () => flush(), [book.id])
  useFlushOnHide(() => flush(true))

  const finish = async () => {
    clearTimeout(pending.current)
    pending.current = undefined
    const change = await finishBook(book.id, today())
    onEdit(false)
    onFinished()
    if (change) toast({ message: change.message, undo: () => restore(change.undo) })
  }

  const since = reading?.start ? t.library.since(formatDayMonth(reading.start)) : ''
  const meta = fraction > 0 && pages ? t.library.pageOf(page!, pages) : since

  return (
    <article className={`now-row${editing ? ' editing' : ''}`} data-book={book.id}>
      <Link to={{ name: 'book', id: book.id }} tabIndex={-1} aria-hidden="true">
        <Cover book={book} className="now-cover" />
      </Link>
      <div className="now-text">
        <h3>
          <Link to={{ name: 'book', id: book.id }}>{book.title}</Link>
        </h3>
        <p>{authorsAndGenre(book)}</p>
        {book.series && <p className="now-series caps">{t.book.seriesLine(book.series, book.seriesIndex)}</p>}
        {meta && <p className="now-meta caps num">{meta}</p>}
      </div>
      {fraction > 0 ? (
        <button
          type="button"
          className="now-pct num"
          aria-expanded={editing}
          aria-label={t.library.editProgress(pct)}
          onClick={() => onEdit(!editing)}
        >
          {pct}
          <small>%</small>
        </button>
      ) : (
        <button
          type="button"
          className="now-add"
          aria-expanded={editing}
          aria-label={t.library.noteProgress}
          onClick={() => onEdit(!editing)}
        >
          +
        </button>
      )}
      {editing ? (
        <Editor
          fraction={fraction}
          pages={pages}
          unit={unit}
          onChange={update}
          onDragging={(d) => (dragging.current = d)}
          onUnit={(u) => void updateBook(book.id, { progressUnit: u })}
          onFinish={finish}
          onClose={() => onEdit(false)}
        />
      ) : (
        fraction > 0 && (
          <div className="now-bar" aria-hidden="true" onClick={() => onEdit(true)}>
            <i style={{ width: `${pct}%` }} />
            <b style={{ left: `${pct}%` }} />
          </div>
        )
      )}
    </article>
  )
}

function Editor({
  fraction,
  pages,
  unit,
  onChange,
  onDragging,
  onUnit,
  onFinish,
  onClose,
}: {
  fraction: number
  pages?: number
  unit: ProgressUnit
  onChange: (f: number, delay?: number) => void
  onDragging: (d: boolean) => void
  onUnit: (u: ProgressUnit) => void
  onFinish: () => void
  onClose: () => void
}) {
  const track = useRef<HTMLDivElement>(null)
  const inPages = unit === 'pages' && !!pages
  const pct = percentOf(fraction)
  const page = pages ? pageOf(fraction, pages) : undefined
  const shown = inPages ? page! : pct
  const [draft, setDraft] = useState<string | null>(null)

  const fromPointer = (e: PointerEvent) => {
    const box = track.current!.getBoundingClientRect()
    const f = clampFraction((e.clientX - box.left) / box.width)
    // En páginas, el arrastre salta de página en página.
    return pages ? pageOf(f, pages) / pages : f
  }

  const onKey = (e: KeyboardEvent) => {
    const unitStep = inPages ? 1 / pages! : 0.01
    const d = {
      ArrowRight: unitStep,
      ArrowUp: unitStep,
      ArrowLeft: -unitStep,
      ArrowDown: -unitStep,
      PageUp: 10 * unitStep,
      PageDown: -10 * unitStep,
    }[e.key]
    if (d !== undefined) {
      e.preventDefault()
      onChange(fraction + d, 300)
    } else if (e.key === 'Home') {
      e.preventDefault()
      onChange(0, 300)
    } else if (e.key === 'End') {
      e.preventDefault()
      onChange(1, 300)
    }
  }

  return (
    <div
      className="progress-editor"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <div
        ref={track}
        className="progress-track"
        role="slider"
        tabIndex={0}
        aria-label={t.library.whereAreYou}
        aria-valuemin={0}
        aria-valuemax={inPages ? pages : 100}
        aria-valuenow={shown}
        aria-valuetext={t.library.sliderText(pct, page, pages)}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          onDragging(true)
          e.currentTarget.setPointerCapture(e.pointerId)
          onChange(fromPointer(e), 400)
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) onChange(fromPointer(e), 400)
        }}
        onPointerUp={() => onDragging(false)}
        onPointerCancel={() => onDragging(false)}
      >
        <i style={{ width: `${pct}%` }} />
        <b style={{ left: `${pct}%` }} />
      </div>
      <div className="progress-row">
        <button type="button" onClick={() => onChange(step(fraction, -1, unit, pages))}>
          −{inPages ? '10' : '5%'}
          <span className="visually-hidden"> ({t.library.back})</span>
        </button>
        <label className="caps">
          {inPages && 'Pág.'}
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={inPages ? pages : 100}
            value={draft ?? String(shown)}
            aria-label={inPages ? t.library.page : t.library.percent}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => {
              setDraft(e.target.value)
              if (e.target.value !== '') onChange(fromInput(Number(e.target.value), unit, pages), 500)
            }}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
          {inPages ? `de ${pages}` : '%'}
        </label>
        <button type="button" onClick={() => onChange(step(fraction, 1, unit, pages))}>
          +{inPages ? '10' : '5%'}
          <span className="visually-hidden"> ({t.library.forward})</span>
        </button>
      </div>
      <div className="progress-foot">
        {pages ? (
          <Segmented
            label={t.library.unit}
            value={unit}
            onChange={onUnit}
            options={[
              { value: 'percent', label: '%' },
              { value: 'pages', label: 'Pág.' },
            ]}
          />
        ) : null}
        <button type="button" className={`btn-small finish${fraction >= 1 ? ' suggested' : ''}`} onClick={onFinish}>
          {t.library.finishedIt}
        </button>
        <button type="button" className="btn-small btn-solid" onClick={onClose}>
          {t.done}
        </button>
      </div>
    </div>
  )
}

/** La fila tras «Lo terminé»: pide la puntuación ahí mismo. */
export function FinishedRow({ book, onDone }: { book: Book; onDone: () => void }) {
  return (
    <article className="now-row now-finished" data-book={book.id}>
      <Cover book={book} className="now-cover" />
      <div className="now-text">
        <h3>{t.library.finished}</h3>
        <p>{t.library.finishedAsk}</p>
        <div className="now-rate">
          <Rating
            size="m"
            value={book.rating}
            removable
            label={`${t.book.rating} de ${book.title}`}
            onChange={(v) => void updateBook(book.id, { rating: v })}
          />
        </div>
      </div>
      <button type="button" className="btn-small btn-solid" onClick={onDone}>
        {t.library.finishedDone}
      </button>
    </article>
  )
}
