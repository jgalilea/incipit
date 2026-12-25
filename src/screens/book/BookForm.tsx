import { useState } from 'react'
import type { Book } from '../../lib/model'
import { t } from '../../strings'

export type BookFields = Pick<Book, 'title' | 'authors' | 'series' | 'seriesIndex' | 'pages' | 'publisher' | 'year' | 'isbn'>

/** Lo escrito en el formulario, tal cual. */
export type FormValues = Record<'title' | 'authors' | 'series' | 'seriesIndex' | 'pages' | 'publisher' | 'year' | 'isbn', string>

/** Lo escrito, ya con su forma (sin espacios de más, números, ISBN sin guiones). */
export function parseForm(f: Partial<FormValues>): BookFields {
  const text = (s?: string) => s?.trim() || undefined
  const num = (s?: string) => (Number(s) > 0 ? Math.round(Number(s)) : undefined)
  return {
    title: f.title?.trim() ?? '',
    authors: (f.authors ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
    series: text(f.series),
    seriesIndex: text(f.seriesIndex),
    pages: num(f.pages),
    publisher: text(f.publisher),
    year: num(f.year),
    isbn: f.isbn?.replace(/[-\s]/g, '') || undefined,
  }
}

/** Los datos de un libro como se enseñan en el formulario. */
const formValues = (b: Partial<BookFields> = {}): FormValues => ({
  title: b.title ?? '',
  authors: (b.authors ?? []).join(', '),
  series: b.series ?? '',
  seriesIndex: b.seriesIndex ?? '',
  pages: b.pages ? String(b.pages) : '',
  publisher: b.publisher ?? '',
  year: b.year ? String(b.year) : '',
  isbn: b.isbn ?? '',
})

/**
 * Lo que el usuario ha cambiado: compara con lo que tenía el formulario al abrirse, no con el libro de
 * ahora (que puede haber cambiado por detrás).
 */
export function editedFields(opened: Partial<BookFields>, now: BookFields): { before: BookFields; patch: Partial<BookFields> } {
  const before = parseForm(formValues(opened))
  const keys = Object.keys(now) as (keyof BookFields)[]
  return { before, patch: Object.fromEntries(keys.filter((k) => String(now[k] ?? '') !== String(before[k] ?? '')).map((k) => [k, now[k]])) }
}

/** Formulario de los datos del libro: para el alta manual y para «Editar». */
export function BookForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
  children,
  draft,
  onDraft,
}: {
  initial?: Partial<BookFields>
  /** Lo que ya estaba escrito (manda sobre `initial`). */
  draft?: Partial<FormValues>
  /** Cada cambio, para guardarlo como borrador. */
  onDraft?: (values: FormValues) => void
  submitLabel: string
  onSubmit: (f: BookFields) => void | Promise<void>
  onCancel: () => void
  children?: React.ReactNode
}) {
  const [f, setF] = useState({ ...formValues(initial), ...draft })
  const [error, setError] = useState(false)
  const field = (k: keyof typeof f) => ({
    value: f[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const next = { ...f, [k]: e.target.value }
      setF(next)
      onDraft?.(next)
    },
  })

  return (
    <form
      className="book-form"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!f.title.trim()) return setError(true)
        await onSubmit(parseForm(f))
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
