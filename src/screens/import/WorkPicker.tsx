import { useState } from 'react'
import { search, type SearchHit } from '../../catalog/search'
import { CatalogError } from '../../catalog/openLibrary'
import { t } from '../../strings'
import { Cover } from '../../ui/Cover'

/** Buscar la obra correcta en el catálogo y elegirla (para corregir un emparejamiento). */
export function WorkPicker({ initial, onPick, onCancel }: { initial: string; onPick: (hit: SearchHit) => Promise<void>; onCancel: () => void }) {
  const [q, setQ] = useState(initial)
  const [hits, setHits] = useState<SearchHit[] | null>(null)
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'offline' | 'saving'>('idle')

  const run = async () => {
    if (!q.trim()) return
    setState('loading')
    try {
      setHits((await search(q)).hits)
      setState('idle')
    } catch (e) {
      setState(e instanceof CatalogError && e.kind === 'offline' ? 'offline' : 'error')
    }
  }

  return (
    <div className="picker">
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={t.search.label} autoFocus />
        <button type="submit" className="btn-small btn-solid">
          {t.search.title}
        </button>
        <button type="button" className="btn-small" onClick={onCancel}>
          {t.cancel}
        </button>
      </form>
      {state === 'loading' && <p className="note">{t.search.searching}</p>}
      {state === 'saving' && <p className="note">Guardando…</p>}
      {state === 'error' && <p className="error">{t.search.error}</p>}
      {state === 'offline' && <p className="error">{t.search.offline}</p>}
      {hits && hits.length === 0 && <p className="note">{t.search.none}</p>}
      {hits && hits.length > 0 && (
        <ul className="hits compact">
          {hits.map((h) => (
            <li key={h.workId}>
              <button
                type="button"
                className="hit"
                disabled={state === 'saving'}
                onClick={async () => {
                  setState('saving')
                  try {
                    await onPick(h)
                  } catch {
                    setState('error')
                  }
                }}
              >
                <Cover book={h} size="S" className="hit-cover" />
                <span>
                  <b>{h.title}</b>
                  <small>
                    {h.authors[0] ?? ''}
                    {h.year ? ` · ${h.year}` : ''} · {t.search.editions(h.editions)}
                  </small>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
