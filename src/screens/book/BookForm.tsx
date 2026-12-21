import { useState } from 'react'
import type { Book } from '../../lib/model'
import { t } from '../../strings'

export type BookFields = Pick<Book, 'title' | 'authors' | 'series' | 'seriesIndex' | 'pages' | 'publisher' | 'year' | 'isbn'>

/** Formulario de los datos del libro: para el alta manual y para «Editar». */
export function BookForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  children,
}: {
  initial?: Partial<BookFields>
  submitLabel: string
  onSubmit: (f: BookFields) => void | Promise<void>
  onCancel: () => void
  children?: React.ReactNode
}) {
  const [f, setF] = useState({
    title: initial?.title ?? '',
    authors: (initial?.authors ?? []).join(', '),
    series: initial?.series ?? '',
    seriesIndex: initial?.seriesIndex ?? '',
    pages: initial?.pages ? String(initial.pages) : '',
    publisher: initial?.publisher ?? '',
    year: initial?.year ? String(initial.year) : '',
    isbn: initial?.isbn ?? '',
  })
  const [error, setError] = useState(false)
  const field = (k: keyof typeof f) => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }),
  })
  const num = (s: string) => (Number(s) > 0 ? Math.round(Number(s)) : undefined)

  return (
    <form
      className="book-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!f.title.trim()) return setError(true)
        await onSubmit({
          title: f.title.trim(),
          authors: f.authors
            .split(',')
            .map((a) => a.trim())
            .filter(Boolean),
          series: f.series.trim() || undefined,
          seriesIndex: f.seriesIndex.trim() || undefined,
          pages: num(f.pages),
          publisher: f.publisher.trim() || undefined,
          year: num(f.year),
          isbn: f.isbn.replace(/[-\s]/g, '') || undefined,
        })
      }}
    >
      <label className="wide">
        <span className="caps">{t.edit.fieldTitle}</span>
        <input {...field('title')} required aria-invalid={error && !f.title.trim()} autoFocus />
      </label>
      {error && !f.title.trim() && <p className="error wide">{t.edit.required}</p>}
      <label className="wide">
        <span className="caps">{t.edit.fieldAuthors}</span>
        <input {...field('authors')} />
      </label>
      <label>
        <span className="caps">{t.edit.fieldSeries}</span>
        <input {...field('series')} />
      </label>
      <label>
        <span className="caps">{t.edit.fieldSeriesIndex}</span>
        <input {...field('seriesIndex')} inputMode="decimal" />
      </label>
      <label>
        <span className="caps">{t.edit.fieldPages}</span>
        <input {...field('pages')} type="number" inputMode="numeric" min={1} />
      </label>
      <label>
        <span className="caps">{t.edit.fieldYear}</span>
        <input {...field('year')} type="number" inputMode="numeric" min={1} max={2100} />
      </label>
      <label>
        <span className="caps">{t.edit.fieldPublisher}</span>
        <input {...field('publisher')} />
      </label>
      <label>
        <span className="caps">{t.edit.fieldIsbn}</span>
        <input {...field('isbn')} inputMode="numeric" />
      </label>
      {children}
      <div className="actions wide">
        <button type="submit" className="btn btn-solid">
          {submitLabel}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t.cancel}
        </button>
      </div>
    </form>
  )
}
