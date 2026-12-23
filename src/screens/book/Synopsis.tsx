import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { toWork } from '../../catalog/apply'
import { descriptionOf, getWork } from '../../catalog/openLibrary'
import { wikipediaSummary } from '../../catalog/wikidata'
import { db } from '../../db/db'
import { t } from '../../strings'
import { Description } from '../../ui/Description'

/**
 * Sinopsis de la obra. Si tiene artículo en la Wikipedia en español (lo dice
 * Wikidata), su resumen va primero; la de Open Library, casi siempre en
 * inglés, queda debajo a un toque. Las dos se guardan para verlas sin red.
 */
export function Synopsis({ workId }: { workId?: string }) {
  const work = useLiveQuery(() => (workId ? db.works.get(workId) : undefined), [workId])
  const [state, setState] = useState<'idle' | 'loading' | 'failed'>('idle')
  // El resumen va con el título del artículo al que pertenece: así una
  // respuesta tardía nunca se confunde con la de otra obra.
  const [summary, setSummary] = useState<{ title: string; text: string | null }>()
  const [showOl, setShowOl] = useState(false)

  useEffect(() => {
    if (!workId || work !== undefined) return
    let alive = true
    setState('loading')
    // `work` es undefined también mientras la consulta carga: se mira en la base de
    // datos antes de pedirla, y nunca se pisa lo que ya hay (los datos de Wikidata).
    db.works
      .get(workId)
      .then(async (existing) => {
        if (existing) return
        const w = await getWork(workId, { persist: true })
        if (w) await db.works.put({ ...toWork(w, []), ...(await db.works.get(workId)) })
      })
      .then(() => alive && setState('idle'))
      .catch(() => alive && setState('failed'))
    return () => {
      alive = false
    }
  }, [workId, work])

  const article = work?.wikipediaEs
  useEffect(() => {
    if (!article) return
    void wikipediaSummary(article)
      .catch(() => null)
      .then((text) => setSummary({ title: article, text }))
  }, [article])
  const wiki = article ? (summary?.title === article ? summary.text : undefined) : null

  if (!workId) return <p className="empty">{t.book.noSynopsis}</p>
  if (!work) return <p className="empty">{state === 'loading' ? t.book.loadingSynopsis : t.book.noSynopsis}</p>
  const ol = descriptionOf(work.description)
  if (wiki === undefined && work.wikipediaEs) return <p className="empty">{t.book.loadingSynopsis}</p>

  if (wiki) {
    const url = `https://es.wikipedia.org/wiki/${encodeURIComponent(work.wikipediaEs!.replace(/ /g, '_'))}`
    return (
      <>
        <Description text={wiki} />
        <p className="source caps">
          {t.book.source('')}
          <a href={url} target="_blank" rel="noopener noreferrer">
            Wikipedia
          </a>{' '}
          · CC BY-SA
        </p>
        {ol && (
          <>
            <button type="button" className="link-accent caps" aria-expanded={showOl} onClick={() => setShowOl(!showOl)}>
              {showOl ? t.book.hideOlSynopsis : t.book.showOlSynopsis}
            </button>
            {showOl && (
              <div className="synopsis-alt">
                <Description text={ol} />
                <p className="source caps">{t.book.source('Open Library')}</p>
              </div>
            )}
          </>
        )}
      </>
    )
  }

  if (!ol) return <p className="empty">{t.book.noSynopsis}</p>
  return (
    <>
      <Description text={ol} />
      <p className="source caps">{t.book.source('Open Library')}</p>
    </>
  )
}
