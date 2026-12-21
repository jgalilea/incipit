import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { toWork } from '../../catalog/apply'
import { getWork } from '../../catalog/openLibrary'
import { db } from '../../db/db'
import { t } from '../../strings'

/** Sinopsis de la obra (Open Library), guardada para verla sin conexión. */
export function Synopsis({ workId }: { workId?: string }) {
  const work = useLiveQuery(() => (workId ? db.works.get(workId) : undefined), [workId])
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    if (!workId || work !== undefined) return
    let alive = true
    setState('loading')
    getWork(workId, { persist: true })
      .then(async (w) => {
        if (w) await db.works.put(toWork(w, []))
        if (alive) setState('idle')
      })
      .catch(() => alive && setState('failed'))
    return () => {
      alive = false
    }
  }, [workId, work])

  if (!workId) return <p className="empty">{t.book.noSynopsis}</p>
  if (!work) return <p className="empty">{state === 'loading' ? t.book.loadingSynopsis : t.book.noSynopsis}</p>
  if (!work.description) return <p className="empty">{t.book.noSynopsis}</p>

  // Las sinopsis de Open Library traen a veces enlaces y notas en Markdown al final.
  const text = work.description.replace(/\r/g, '').split(/\n-{3,}\n|\n\s*\(\[source\]/)[0]!.trim()
  const long = text.length > 600
  return (
    <>
      <p className="prose">{long && !expanded ? `${text.slice(0, 560).replace(/\s+\S*$/, '')}…` : text}</p>
      {long && (
        <button type="button" className="link-accent caps" onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Ver menos' : 'Ver más'}
        </button>
      )}
      <p className="source caps">{t.book.source('Open Library')}</p>
    </>
  )
}
