import { useState } from 'react'
import { editReadingDates, removeReading, restore, setStatus } from '../../db/repo'
import { formatDate, today } from '../../lib/dates'
import type { Book, Reading } from '../../lib/model'
import { EDIT_ERRORS, openReading, readingDays, sortReadings } from '../../lib/readings'
import { t } from '../../strings'
import { useToast } from '../../ui/Toast'

/** Historial de lecturas: tocar una para corregir sus fechas o eliminarla. Todo se puede deshacer. */
export function Readings({ book, readings }: { book: Book; readings: Reading[] }) {
  const [editing, setEditing] = useState<string | null>(null)
  const toast = useToast()
  const now = today()
  const list = sortReadings(readings)
  const hasFinished = list.some((r) => r.result === 'finished')

  const edit = async (r: Reading, patch: { start?: string | null; end?: string | null }) => {
    const res = await editReadingDates(book.id, r.id, patch, now)
    if ('error' in res) return toast({ message: EDIT_ERRORS[res.error] })
    toast({ message: res.message, undo: () => restore(res.undo) })
  }

  return (
    <div className="readings">
      {list.length === 0 && <p className="empty">{t.book.notReadYet}</p>}
      {list.map((r, i) => {
        const open = editing === r.id
        const days = readingDays(r, now)
        return (
          <div key={r.id} className={`reading${open ? ' editing' : ''}`}>
            <button type="button" className="reading-row" aria-expanded={open} onClick={() => setEditing(open ? null : r.id)}>
              <span className="reading-n num">{String(i + 1).padStart(2, '0')}</span>
              <span className="num">
                {r.start ? formatDate(r.start) : t.book.unknown} → {r.end ? formatDate(r.end) : r.result === 'ongoing' ? t.book.today : t.book.unknown}
                {r.result === 'ongoing' && <em className="tag tag-accent">En curso</em>}
                {r.result === 'abandoned' && <em className="tag">Abandonada</em>}
              </span>
              <span className="reading-days num">{days ? t.book.days(days) : '—'}</span>
            </button>
            {open && (
              <div className="reading-editor">
                <label>
                  <span className="caps">{t.book.start}</span>
                  <input type="date" value={r.start ?? ''} max={r.end ?? now} onChange={(e) => edit(r, { start: e.target.value || null })} />
                </label>
                <label>
                  <span className="caps">{r.result === 'ongoing' ? t.book.endOpen : t.book.end}</span>
                  <input type="date" value={r.end ?? ''} min={r.start ?? undefined} max={now} onChange={(e) => edit(r, { end: e.target.value || null })} />
                </label>
                <div className="reading-editor-foot">
                  <button
                    type="button"
                    className="btn-small danger"
                    onClick={async () => {
                      const c = await removeReading(book.id, r.id)
                      setEditing(null)
                      toast({ message: c.message, undo: () => restore(c.undo) })
                    }}
                  >
                    {t.book.deleteReading}
                  </button>
                  <button type="button" className="btn-small btn-solid" onClick={() => setEditing(null)}>
                    {t.done}
                  </button>
                </div>
              </div>
            )}
          </div>
        )
      })}
      {!openReading(list) && (
        <button
          type="button"
          className="link-accent caps"
          onClick={async () => {
            const c = await setStatus(book.id, 'reading', now)
            if (c) toast({ message: c.message, undo: () => restore(c.undo) })
          }}
        >
          {hasFinished ? t.book.reread : t.book.startReading}
        </button>
      )}
    </div>
  )
}
