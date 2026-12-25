import { useState } from 'react'
import { addBook } from '../../db/repo'
import { today } from '../../lib/dates'
import { changedFields, marks } from '../../lib/manual'
import { STATUSES, type Status } from '../../lib/model'
import { back, navigate } from '../../router'
import { STATUS_LABEL, t } from '../../strings'
import { scanText } from '../../searchStrings'
import { Segmented } from '../../ui/Segmented'
import { BookForm, parseForm, type FormValues } from './BookForm'
import { clearDraft, loadDraft, saveDraft } from './draft'

/**
 * Alta manual, para lo que no está en el catálogo. Lleva portada tipográfica. Con `isbn` (del
 * escáner) sale ya puesto, con los datos de la BNE si los tenía, y lo escrito se guarda.
 */
export function ManualAdd({ isbn }: { isbn?: string }) {
  const [draft] = useState(() => (isbn ? loadDraft(isbn) : null))
  const [status, setStatus] = useState<Status>(draft?.status ?? 'toRead')
  const [values, setValues] = useState(draft?.values)
  const keep = (next: Partial<FormValues> | undefined, s: Status) => {
    if (isbn) saveDraft(isbn, { values: { isbn, ...next }, prefill: draft?.prefill, status: s, source: draft?.source })
  }
  const done = () => isbn && clearDraft(isbn)
  return (
    <main className="screen">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'search' })}>
          ← {t.tabs.search}
        </button>
      </nav>
      <h1 className="page-title">{t.edit.newTitle}</h1>
      {draft?.source && <p className="note draft-note">{draft.source === 'bne' ? scanText.fromBne : scanText.nowhere}</p>}
      <BookForm
        initial={{ isbn }}
        draft={draft?.values}
        onDraft={(next) => {
          setValues(next)
          keep(next, status)
        }}
        submitLabel="Añadir"
        onCancel={() => {
          done()
          back({ name: 'search' })
        }}
        onSubmit={async (f) => {
          // Lo que no venía ya puesto (de la BNE o el ISBN leído) lo ha escrito el usuario.
          const typed = marks(changedFields(parseForm(draft?.prefill ?? { isbn }), f))
          const book = await addBook(
            { ...f, source: 'manual', seriesSource: f.series ? 'manual' : undefined, ...typed },
            status,
            today(),
          )
          done()
          // Con ISBN hay géneros que buscar: ya, sin esperar a que se vuelva a abrir la app.
          if (book.isbn) void import('../../catalog/enrich').then((m) => m.enrichBook(book.id)).catch(() => undefined)
          navigate({ name: 'book', id: book.id }, { replace: true })
        }}
      >
        <div className="wide">
          <span className="caps label">{t.book.status}</span>
          <Segmented
            variant="wide"
            label={t.book.status}
            value={status}
            onChange={(s) => {
              setStatus(s)
              keep(values, s)
            }}
            options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))}
          />
        </div>
      </BookForm>
    </main>
  )
}
