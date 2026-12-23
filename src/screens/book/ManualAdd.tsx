import { useState } from 'react'
import { addBook } from '../../db/repo'
import { today } from '../../lib/dates'
import { STATUSES, type Status } from '../../lib/model'
import { back, navigate } from '../../router'
import { STATUS_LABEL, t } from '../../strings'
import { Segmented } from '../../ui/Segmented'
import { BookForm } from './BookForm'

/** Alta manual, para lo que no está en el catálogo. Lleva portada tipográfica. */
export function ManualAdd() {
  const [status, setStatus] = useState<Status>('toRead')
  return (
    <main className="screen">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'search' })}>
          ← {t.tabs.search}
        </button>
      </nav>
      <h1 className="page-title">{t.edit.newTitle}</h1>
      <BookForm
        submitLabel="Añadir"
        onCancel={() => back({ name: 'search' })}
        onSubmit={async (f) => {
          const book = await addBook({ ...f, source: 'manual', seriesSource: f.series ? 'manual' : undefined }, status, today())
          navigate({ name: 'book', id: book.id }, { replace: true })
        }}
      >
        <div className="wide">
          <span className="caps label">{t.book.status}</span>
          <Segmented variant="wide" label={t.book.status} value={status} onChange={setStatus} options={STATUSES.map((s) => ({ value: s, label: STATUS_LABEL[s] }))} />
        </div>
      </BookForm>
    </main>
  )
}
