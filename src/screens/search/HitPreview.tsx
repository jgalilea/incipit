import { useEffect, useRef, useState } from 'react'
import { toEdition } from '../../catalog/edition'
import { splitTitle } from '../../catalog/text'
import type { MatchResult } from '../../catalog/match'
import { descriptionOf, getWork, type OLWork } from '../../catalog/openLibrary'
import { resolveWork, type SearchHit } from '../../catalog/search'
import { wikidataForWork } from '../../catalog/enrich'
import { wikipediaSummary, type WikidataInfo, type WikidataSeries } from '../../catalog/wikidata'
import { STATUSES, type Status } from '../../lib/model'
import { STATUS_LABEL, t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Link } from '../../ui/TabBar'
import { Description } from '../../ui/Description'

/**
 * Ficha previa de un resultado de búsqueda: lo que hace falta para decidir
 * antes de añadirlo (sinopsis, páginas, edición). La obra llega enseguida;
 * la edición principal tarda más (Open Library lista todas las ediciones).
 * Lo cargado se guarda en caché y se reutiliza al añadir.
 */
export function HitPreview({
  hit,
  added,
  onAdd,
  onOpen,
  onUndo,
  onEdition,
  onSeries,
  knownSeries,
}: {
  hit: SearchHit
  /** Si ya se añadió desde aquí: el detalle sigue abierto con la confirmación. */
  added?: Status
  onAdd: (status: Status, resolved: MatchResult | null) => void
  onOpen: () => void
  onUndo: () => void
  /** Avisa de la edición que se guardaría, para que la cabecera del resultado muestre la misma. */
  onEdition?: (e: { title: string; coverId?: number }) => void
  /** Avisa de la saga que ha encontrado (por autor y título), para que la lista la muestre también. */
  onSeries?: (s: WikidataSeries) => void
  /** La saga que ya encontró la lista (si la ficha previa no la encuentra por su cuenta). */
  knownSeries?: WikidataSeries
}) {
  const [work, setWork] = useState<OLWork | null | undefined>(undefined)
  const addRef = useRef<HTMLDivElement>(null)
  const [addHeight, setAddHeight] = useState<number | null>(null)
  const [resolved, setResolved] = useState<MatchResult | null | undefined>(undefined)
  // Wikidata: saga y sinopsis en español (de la Wikipedia), si las hay.
  const [wd, setWd] = useState<{ info: WikidataInfo | null; summary: string | null } | undefined>(undefined)

  useEffect(() => {
    let alive = true
    getWork(hit.workId, { persist: true })
      .then((w) => alive && setWork(w))
      .catch(() => alive && setWork(null))
    resolveWork(hit.workId)
      .then((m) => alive && setResolved(m))
      .catch(() => alive && setResolved(null))
    // Si Wikidata tarda más de 4 s, se sigue sin ella (y si llega luego, se añade).
    const giveUp = setTimeout(() => alive && setWd((v) => v ?? { info: null, summary: null }), 4000)
    wikidataForWork(hit.workId, [hit.title])
      .then(async (info) => {
        const summary = info?.wikipediaEs ? await wikipediaSummary(info.wikipediaEs).catch(() => null) : null
        if (alive) setWd({ info, summary })
      })
      .catch(() => alive && setWd((v) => v ?? { info: null, summary: null }))
      .finally(() => clearTimeout(giveUp))
    return () => {
      alive = false
    }
  }, [hit.workId])

  useEffect(() => {
    if (wd?.info?.series) onSeries?.(wd.info.series)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wd?.info?.series?.item])

  const series = wd?.info?.series ?? knownSeries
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
            <dd>
              {/* Autor y saga: al tocarlos se busca por ese término (como en la ficha). */}
              {hit.authors.length
                ? hit.authors.slice(0, 3).map((a, i) => (
                    <span key={a}>
                      {i > 0 && ', '}
                      <Link className="data-link" to={{ name: 'search', q: a }}>
                        {a}
                      </Link>
                    </span>
                  ))
                : '—'}
            </dd>
          </div>
          {series && (
            <div>
              <dt className="caps">{t.book.series}</dt>
              <dd>
                <Link className="data-link" to={{ name: 'search', q: series.name }}>
                  {series.name}
                </Link>
                {series.index ? ` · ${series.index}` : ''}
              </dd>
            </div>
          )}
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

      {edition && (
        <p className="hit-edition-note">{resolved?.fellBackToOriginal ? t.search.preview.savesOriginal : t.search.preview.savesSpanish}</p>
      )}

      <div className="hit-preview-synopsis">
        <p className="caps muted">{t.book.synopsis}</p>
        {work === undefined || wd === undefined ? (
          <p className="note">{t.book.loadingSynopsis}</p>
        ) : wd.summary ? (
          <>
            <Description text={wd.summary} threshold={420} />
            <p className="source caps">{t.book.source('Wikipedia')} · CC BY-SA</p>
          </>
        ) : text ? (
          <Description text={text} threshold={420} />
        ) : (
          <p className="note">{t.book.noSynopsis}</p>
        )}
      </div>

      {added ? (
        // Confirmación en el sitio, con la misma forma y altura que «Añadir como»: no se mueve nada.
        <div className="hit-add hit-added" role="status" style={addHeight ? { minHeight: addHeight } : undefined}>
          <span className="caps">
            <span aria-hidden="true">✓ </span>
            {t.search.addedTo(STATUS_LABEL[added])}
          </span>
          <div className="hit-add-buttons">
            <button type="button" className="btn-small btn-solid" onClick={onOpen}>
              {t.search.openBook}
            </button>
            <button type="button" className="btn-small" onClick={onUndo}>
              {t.undo}
            </button>
          </div>
        </div>
      ) : (
        <div className="hit-add" ref={addRef}>
          <span className="caps">{t.search.addAs}</span>
          <div className="hit-add-buttons">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                className="btn-small"
                onClick={() => {
                  // La confirmación ocupa lo mismo (si los botones iban en dos filas, también).
                  setAddHeight(addRef.current?.offsetHeight ?? null)
                  onAdd(s, resolved ?? null)
                }}
              >
                {STATUS_LABEL[s]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
