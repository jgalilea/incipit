import { useEffect, useRef, useState } from 'react'
import { toEdition, type Candidate } from '../../catalog/edition'
import { splitTitle } from '../../catalog/text'
import type { MatchResult } from '../../catalog/match'
import { descriptionOf, getWork, type OLWork } from '../../catalog/openLibrary'
import { resolveWork, type SearchHit } from '../../catalog/search'
import { previewGenres, wikidataForWork } from '../../catalog/enrich'
import { wikipediaSummary, type WikidataInfo, type WikidataSeries } from '../../catalog/wikidata'
import { STATUSES, type Status } from '../../lib/model'
import { genreName, type GenreId } from '../../lib/genres'
import { genreText } from '../../genreStrings'
import { STATUS_LABEL, t } from '../../strings'
import { editionsText, searchText } from '../../searchStrings'
import { Cover } from '../../ui/Cover'
import { CloseButton } from '../../ui/CloseButton'
import { Link } from '../../ui/TabBar'
import { Description } from '../../ui/Description'
import { Translatable } from '../../ui/Translatable'
import { toWork } from '../../catalog/apply'
import { EditionList } from '../book/EditionPicker'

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
  onClose,
  scanned,
}: {
  /** La edición que se ha escaneado: es la que se guardará. */
  scanned?: Candidate
  hit: SearchHit
  /** Si ya se añadió desde aquí: el detalle sigue abierto con la confirmación. */
  added?: Status
  /** `pinned`: la edición la eligió el usuario aquí; `edition`: la escaneada. */
  onAdd: (status: Status, resolved: MatchResult | null, pinned: boolean, edition?: Candidate) => void
  onOpen: () => void
  onUndo: () => void
  /** Avisa de la edición que se guardaría, para que la cabecera del resultado muestre la misma. */
  onEdition?: (e: { title: string; coverId?: number }) => void
  /** Avisa de la saga que ha encontrado (por autor y título), para que la lista la muestre también. */
  onSeries?: (s: WikidataSeries) => void
  /** La saga que ya encontró la lista (si la ficha previa no la encuentra por su cuenta). */
  knownSeries?: WikidataSeries
  /** Cerrar el detalle (además de volver a tocar el resultado). */
  onClose: () => void
}) {
  const [work, setWork] = useState<OLWork | null | undefined>(undefined)
  const addRef = useRef<HTMLDivElement>(null)
  const [addHeight, setAddHeight] = useState<number | null>(null)
  const [resolved, setResolved] = useState<MatchResult | null | undefined>(undefined)
  // Edición elegida aquí, antes de añadir (si no, la automática).
  const [picked, setPicked] = useState<Candidate | null>(scanned ?? null)
  const [picking, setPicking] = useState(false)
  // Wikidata: saga y sinopsis en español (de la Wikipedia), si las hay.
  const [wd, setWd] = useState<{ info: WikidataInfo | null; summary: string | null } | undefined>(undefined)

  useEffect(() => {
    let alive = true
    // Al cerrar el detalle se deja de esperar (y se dejan de pedir páginas de ediciones).
    const ctrl = new AbortController()
    const signal = ctrl.signal
    getWork(hit.workId, { persist: true, signal })
      .then((w) => alive && setWork(w))
      .catch(() => alive && setWork(null))
    resolveWork(hit.workId, 'es', { signal })
      .then((m) => alive && setResolved(m))
      .catch(() => alive && setResolved(null))
    // Si Wikidata tarda más de 4 s, se sigue sin ella (y si llega luego, se añade).
    const giveUp = setTimeout(() => alive && setWd((v) => v ?? { info: null, summary: null }), 4000)
    wikidataForWork(hit.workId, [hit.title], { signal })
      .then(async (info) => {
        const summary = info?.wikipediaEs ? await wikipediaSummary(info.wikipediaEs, { signal }).catch(() => null) : null
        if (alive) setWd({ info, summary })
      })
      .catch(() => alive && setWd((v) => v ?? { info: null, summary: null }))
      .finally(() => clearTimeout(giveUp))
    return () => {
      alive = false
      ctrl.abort()
      clearTimeout(giveUp)
    }
  }, [hit.workId])

  useEffect(() => {
    if (wd?.info?.series) onSeries?.(wd.info.series)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wd?.info?.series?.item])

  const series = wd?.info?.series ?? knownSeries
  const main = picked ?? resolved?.main
  const edition = main ? toEdition(main.edition, hit.workId) : undefined
  // Lo que se guarda al añadir: con la edición elegida, si la hay (y en su idioma).
  const toSave: MatchResult | null = resolved
    ? picked
      ? { ...resolved, main: picked, fellBackToOriginal: picked.language ? picked.language !== 'spa' : resolved.fellBackToOriginal }
      : resolved
    : null

  useEffect(() => {
    if (edition) onEdition?.({ title: splitTitle(edition.title).title || edition.title, coverId: edition.coverId ?? hit.coverId })
    // Solo cuando llega la edición elegida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edition?.id])
  // Los géneros que tendrá al añadirlo: cuando ya se conocen la obra, la edición y lo de Wikidata.
  const [genres, setGenres] = useState<GenreId[] | undefined>(undefined)
  const ready = work !== undefined && wd !== undefined && (resolved !== undefined || !!picked)
  const isbn = edition?.isbn13 ?? edition?.isbn10
  useEffect(() => {
    if (!ready) return
    const ctrl = new AbortController()
    const titles = [hit.title, edition?.title, work?.title, wd?.info?.titleEs].filter((x): x is string => !!x)
    previewGenres({ titles, subjects: work?.subjects, item: wd?.info?.item, isbn }, { signal: ctrl.signal })
      .then((ids) => !ctrl.signal.aborted && setGenres(ids))
      .catch(() => !ctrl.signal.aborted && setGenres((old) => old ?? []))
    return () => ctrl.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, isbn, wd?.info?.item])
  const text = work ? descriptionOf(work.description) : undefined
  const loadingEdition = resolved === undefined && !picked

  return (
    <div className="hit-preview">
      {/* Pegada a la raya de arriba: es del detalle, no del autor. */}
      <CloseButton className="hit-preview-close" label={t.closeLabels.detail} onClick={onClose} />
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
          {/* Siempre ocupa su sitio, también mientras se buscan: que nada salte. */}
          <div className="hit-genres">
            <dt className="caps">{genreText.title}</dt>
            <dd>
              {genres ? genres.map(genreName).join(' · ') || genreText.none : <span className="muted">{genreText.loading}</span>}
            </dd>
          </div>
          {hit.year && (
            <div>
              <dt className="caps">{searchText.preview.firstPublished}</dt>
              <dd className="num">{hit.year}</dd>
            </div>
          )}
          <div>
            <dt className="caps">{t.book.edition}</dt>
            <dd>
              {loadingEdition ? (
                <span className="muted">{searchText.preview.loading}</span>
              ) : edition ? (
                [edition.publisher, edition.year].filter(Boolean).join(', ') || '—'
              ) : (
                searchText.preview.noSpanish
              )}
              {/* Elegir la edición antes de añadirla (como «Cambiar edición» en la ficha). */}
              {/* Tras añadir ya no se cambia aquí (sino en la ficha); sigue ocupando su sitio para que nada salte. */}
              {resolved && (
                <button
                  style={added ? { visibility: 'hidden' } : undefined}
                  tabIndex={added ? -1 : undefined}
                  type="button"
                  className="link-accent caps edition-change"
                  aria-expanded={picking}
                  onClick={() => setPicking(!picking)}
                >
                  {t.book.changeEdition}
                </button>
              )}
            </dd>
          </div>
          <div>
            <dt className="caps">{t.book.pages}</dt>
            <dd className="num">
              {loadingEdition ? (
                <span className="muted">{searchText.preview.loading}</span>
              ) : (
                (edition?.pages?.toLocaleString('es-ES') ?? '—')
              )}
            </dd>
          </div>
          <div>
            <dt className="caps">{searchText.preview.editions}</dt>
            <dd className="num">{hit.editions.toLocaleString('es-ES')}</dd>
          </div>
        </dl>
      </div>

      {picking && (
        <div className="edition-picker">
          <div className="panel-head">
            <span className="caps">{editionsText.title}</span>
            <CloseButton label={t.closeLabels.editions} onClick={() => setPicking(false)} />
          </div>
          <EditionList
            workId={hit.workId}
            authors={hit.authors}
            language="es"
            currentId={edition?.id}
            onChoose={(c) => {
              setPicked(c)
              setPicking(false)
            }}
          />
        </div>
      )}

      {edition && !picking && (
        <p className="hit-edition-note" key={edition.id}>
          {picked && picked === scanned
            ? searchText.preview.savesScanned
            : picked
            ? searchText.preview.savesPicked
            : resolved?.fellBackToOriginal
              ? searchText.preview.savesOriginal
              : searchText.preview.savesSpanish}
          {picked && (
            <>
              {' '}
              <button
                type="button"
                className="link-accent"
                style={added ? { visibility: 'hidden' } : undefined}
                tabIndex={added ? -1 : undefined}
                onClick={() => setPicked(null)}
              >
                {editionsText.automatic}
              </button>
            </>
          )}
        </p>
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
          <Translatable key={hit.workId} workId={hit.workId} text={text} threshold={420} source={false} work={() => toWork(work!, hit.authors)} />
        ) : (
          <p className="note">{t.book.noSynopsis}</p>
        )}
      </div>

      {added ? (
        // Confirmación en el sitio, con la misma forma y altura que «Añadir como»: no se mueve nada.
        <div className="hit-add hit-added" role="status" style={addHeight ? { minHeight: addHeight } : undefined}>
          <span className="caps">
            <span aria-hidden="true">✓ </span>
            {searchText.addedTo(STATUS_LABEL[added])}
          </span>
          <div className="hit-add-buttons">
            <button type="button" className="btn-small btn-solid" onClick={onOpen}>
              {searchText.openBook}
            </button>
            <button type="button" className="btn-small" onClick={onUndo}>
              {t.undo}
            </button>
          </div>
        </div>
      ) : (
        <div className="hit-add" ref={addRef}>
          <span className="caps">{searchText.addAs}</span>
          <div className="hit-add-buttons">
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                className="btn-small"
                onClick={() => {
                  // La confirmación ocupa lo mismo (si los botones iban en dos filas, también).
                  setAddHeight(addRef.current?.offsetHeight ?? null)
                  onAdd(s, toSave, !!picked, picked && picked === scanned ? picked : undefined)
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
