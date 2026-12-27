import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState } from 'react'
import { downloadBackup } from '../../backup/backup'
import { loadReminder, prepareReminder, showReminder, snoozeReminder } from '../../backup/reminder'
import { navigate } from '../../router'
import { backupText } from '../../settingsStrings'
import { useSyncState } from '../../sync/useSync'
import { useToast } from '../../ui/Toast'

/**
 * Recordatorio de copia de seguridad en la Biblioteca (boceto I, opción A). Las reglas, en
 * backup/reminder.ts. Tras guardar o aplazar, la confirmación ocupa el mismo sitio (nada se mueve)
 * hasta salir de la pantalla.
 */
export default function BackupNotice({ books }: { books: number }) {
  const sync = useSyncState()
  const toast = useToast()
  const [done, setDone] = useState('')
  const [saving, setSaving] = useState(false)
  const confirmation = useRef<HTMLParagraphElement>(null)
  const hasBooks = books > 0

  useEffect(() => {
    void prepareReminder(hasBooks).catch(() => undefined)
  }, [hasBooks])
  const dates = useLiveQuery(() => loadReminder(), [])
  // Los botones desaparecen: el foco pasa a la confirmación (y así se anuncia, una sola vez).
  useEffect(() => {
    if (done) confirmation.current?.focus()
  }, [done])

  if (!sync || !dates) return null
  const now = Date.now()
  if (!done && !showReminder({ ...dates, linked: sync.linked, books, now })) return null

  const save = async () => {
    setSaving(true)
    try {
      await downloadBackup()
      setDone(backupText.saved)
    } catch {
      toast({ message: backupText.failed })
    }
    setSaving(false)
  }

  return (
    <section className={`backup-notice${done ? ' done' : ''}`} aria-label={backupText.title}>
      <div className="backup-notice-ask">
        <b className="caps">{backupText.title}</b>
        <p>
          {backupText.only(books)} {backupText.last(dates.lastExport, now)}
        </p>
        <div className="backup-notice-actions">
          <button type="button" className="caps" disabled={saving} onClick={() => void save()}>
            {backupText.save}
          </button>
          <button type="button" className="caps" onClick={() => navigate({ name: 'sync' })}>
            {backupText.sync}
          </button>
          <button
            type="button"
            className="caps later"
            onClick={() => void snoozeReminder().then(() => setDone(backupText.snoozed))}
          >
            {backupText.later}
          </button>
        </div>
      </div>
      {done && (
        <p className="backup-notice-done" ref={confirmation} tabIndex={-1}>
          {done}
        </p>
      )}
    </section>
  )
}
