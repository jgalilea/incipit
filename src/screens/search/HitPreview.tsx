import { useEffect, useState } from 'react'
import { toEdition } from '../../catalog/edition'
import { splitTitle } from '../../catalog/text'
import type { MatchResult } from '../../catalog/match'
import { descriptionOf, getWork, type OLWork } from '../../catalog/openLibrary'
import { resolveWork, type SearchHit } from '../../catalog/search'
import { STATUSES, type Status } from '../../lib/model'
import { STATUS_LABEL, t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Description } from '../../ui/Description'

/**
 * Ficha previa de un resultado de búsqueda: lo que hace falta para decidir
 * antes de añadirlo (sinopsis, páginas, edición). La obra llega enseguida;
 * la edición principal tarda más (Open Library lista todas las ediciones).
 * Lo cargado se guarda en caché y se reutiliza al añadir.
 */
export function HitPreview({
  hit,
  onAdd,
  onEdition,
}: {
  hit: SearchHit
  onAdd: (status: Status, resolved: MatchResult | null) => void
  /** Avisa de la edición que se guardaría, para que la cabecera del resultado muestre la misma. */
  onEdition?: (e: { title: string; coverId?: number }) => void
}) {
  const [work, setWork] = useState<OLWork | null | undefined>(undefined)
  const [resolved, setResolved] = useState<MatchResult | null | undefined>(undefined)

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

  useEffect(() => {
    if (edition) onEdition?.({ title: splitTitle(edition.title).title || edition.title, coverId: edition.coverId ?? hit.coverId })
    // Solo cuando llega la edición elegida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edition?.id])
  const text = work ? descriptionOf(work.description) : undefined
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
        ) : text ? (
          <Description text={text} threshold={420} />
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
