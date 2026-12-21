import { useEffect, useState } from 'react'
import { toEdition } from '../../catalog/edition'
import type { MatchResult } from '../../catalog/match'
import { descriptionOf, getWork, type OLWork } from '../../catalog/openLibrary'
import { resolveWork, type SearchHit } from '../../catalog/search'
import { STATUSES, type Status } from '../../lib/model'
import { STATUS_LABEL, t } from '../../strings'
import { Cover } from '../../ui/Cover'

/** Limpia las sinopsis de Open Library (notas y enlaces en Markdown al final). */
export function cleanDescription(text: string): string {
  return text
    .replace(/\r/g, '')
    .split(/\n-{3,}\n|\n\s*\(\[source\]/)[0]!
    .trim()
}

/**
 * Ficha previa de un resultado de búsqueda: lo que hace falta para decidir
 * antes de añadirlo (sinopsis, páginas, edición). La obra llega enseguida;
 * la edición principal tarda más (Open Library lista todas las ediciones).
 * Lo cargado se guarda en caché y se reutiliza al añadir.
 */
export function HitPreview({ hit, onAdd }: { hit: SearchHit; onAdd: (status: Status, resolved: MatchResult | null) => void }) {
  const [work, setWork] = useState<OLWork | null | undefined>(undefined)
  const [resolved, setResolved] = useState<MatchResult | null | undefined>(undefined)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let alive = true
    getWork(hit.workId, { persist: true })
      .then((w) => alive && setWork(w))
      .catch(() => alive && setWork(null))
    resolveWork(hit.workId)
      .then((m) => alive && setResolved(m))
      .catch(() => alive && setResolved(null))
    return () => {
      alive = false
    }
  }, [hit.workId])

  const edition = resolved?.main ? toEdition(resolved.main.edition, hit.workId) : undefined
  const text = work ? descriptionOf(work.description) : undefined
  const synopsis = text ? cleanDescription(text) : undefined
  const long = !!synopsis && synopsis.length > 420
  const loadingEdition = resolved === undefined

  return (
    <div className="hit-preview">
      <div className="hit-preview-head">
        <Cover
          book={{ title: edition?.title ?? hit.title, authors: hit.authors, coverId: edition?.coverId ?? hit.coverId }}
          size="M"
          className="hit-preview-cover"
        />
        <dl className="book-data">
          {edition && edition.title !== hit.title && (
            <div>
              <dt className="caps">{t.search.preview.editionTitle}</dt>
              <dd>{edition.title}</dd>
            </div>
          )}
          <div>
            <dt className="caps">{t.book.author}</dt>
            <dd>{hit.authors.slice(0, 3).join(', ') || '—'}</dd>
          </div>
          {hit.year && (
            <div>
              <dt className="caps">{t.search.preview.firstPublished}</dt>
              <dd className="num">{hit.year}</dd>
            </div>
          )}
          <div>
            <dt className="caps">{t.book.edition}</dt>
            <dd>
              {loadingEdition ? (
                <span className="muted">{t.search.preview.loading}</span>
              ) : edition ? (
                [edition.publisher, edition.year].filter(Boolean).join(', ') || '—'
              ) : (
                t.search.preview.noSpanish
              )}
            </dd>
          </div>
          <div>
            <dt className="caps">{t.book.pages}</dt>
            <dd className="num">
              {loadingEdition ? (
                <span className="muted">{t.search.preview.loading}</span>
              ) : (
                (edition?.pages?.toLocaleString('es-ES') ?? '—')
              )}
            </dd>
          </div>
          <div>
            <dt className="caps">{t.search.preview.editions}</dt>
            <dd className="num">{hit.editions.toLocaleString('es-ES')}</dd>
          </div>
        </dl>
      </div>

      <div className="hit-preview-synopsis">
        <p className="caps muted">{t.book.synopsis}</p>
        {work === undefined ? (
          <p className="note">{t.book.loadingSynopsis}</p>
        ) : synopsis ? (
          <>
            <p className="prose">{long && !expanded ? `${synopsis.slice(0, 380).replace(/\s+\S*$/, '')}…` : synopsis}</p>
            {long && (
              <button type="button" className="link-accent caps" onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Ver menos' : 'Ver más'}
              </button>
            )}
          </>
        ) : (
          <p className="note">{t.book.noSynopsis}</p>
        )}
      </div>

      <div className="hit-add">
        <span className="caps">{t.search.addAs}</span>
        <div className="hit-add-buttons">
          {STATUSES.map((s) => (
            <button key={s} type="button" className="btn-small" onClick={() => onAdd(s, resolved ?? null)}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
