import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { toWork } from '../../catalog/apply'
import { getWork } from '../../catalog/openLibrary'
import { db } from '../../db/db'
import { t } from '../../strings'
import { Description } from '../../ui/Description'

/** Sinopsis de la obra (Open Library), guardada para verla sin conexión. */
export function Synopsis({ workId }: { workId?: string }) {
  const work = useLiveQuery(() => (workId ? db.works.get(workId) : undefined), [workId])
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')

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

  return (
    <>
      <Description text={work.description} />
      <p className="source caps">{t.book.source('Open Library')}</p>
    </>
  )
}
