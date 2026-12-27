import { useEffect, useMemo, useRef, useState } from 'react'
import { useBooks, useReadingsByBook, useSettings } from '../../db/hooks'
import { formatDateDots, MONTHS, today as todayOf, yearOf } from '../../lib/dates'
import type { IsoDate } from '../../lib/model'
import { seasonName, seasonOf, stepSeason, summarize, type Period } from '../../lib/stats'
import { t } from '../../strings'
import { Cover, coverLabel } from '../../ui/Cover'
import { Section } from '../../ui/Section'
import { Segmented } from '../../ui/Segmented'
import { useToast } from '../../ui/Toast'
import { useIncremental } from '../../ui/useIncremental'
import { Link } from '../../ui/TabBar'
import { buckets, exportData, exportPeriodLabel } from '../../export/data'
import { FORMATS, renderSummary, TEMPLATES, type ExportFormat, type Template } from '../../export/render'
import { genreText } from '../../genreStrings'
import { byMainGenre, genreName } from '../../lib/genres'
import { BookBars } from '../../ui/BookBars'
import { insightText } from '../../insightStrings'
import { previousPeriod } from '../../lib/insights'
import { Insights } from './Insights'

const num = (n: number) => n.toLocaleString('es-ES')
type Kind = Period['kind']

const KINDS: { value: Kind; label: string }[] = [
  { value: 'year', label: 'Año' },
  { value: 'month', label: 'Mes' },
  { value: 'season', label: 'Estación' },
  { value: 'range', label: 'Fechas' },
  { value: 'all', label: 'Siempre' },
]

/** Del 1 al 15 de enero, el resumen se abre con el año que acaba de terminar (como el aviso). */
export function defaultYear(today: IsoDate): number {
  const y = yearOf(today)
  return today.slice(5) <= '01-15' ? y - 1 : y
}

/** Lo elegido en el Resumen, guardado en la entrada del historial: al volver «atrás» desde un libro sigue igual. */
interface SummaryView {
  tab: 'summary' | 'stats'
  kind: Kind
  year: number
  month: number
  season: ReturnType<typeof seasonOf>
  from: IsoDate
  to: IsoDate
  compare: boolean
}

/**
 * Resumen de un periodo (año, mes, verano, fechas o desde siempre; boceto F,
 * variante A) con la imagen para compartir en cuatro plantillas.
 */
export function Summary() {
  const books = useBooks()
  const readings = useReadingsByBook()
  const settings = useSettings()
  const toast = useToast()
  const today = todayOf()
  const [saved] = useState(() => (history.state as { summary?: Partial<SummaryView> } | null)?.summary ?? {})
  const [tab, setTab] = useState<SummaryView['tab']>(saved.tab ?? 'summary')
  const [compare, setCompare] = useState(saved.compare ?? false)
  const [kind, setKind] = useState<Kind>(saved.kind ?? 'year')
  const [year, setYear] = useState(saved.year ?? defaultYear(today))
  const [month, setMonth] = useState(saved.month ?? Number(today.slice(5, 7)))
  const [season, setSeason] = useState(saved.season ?? seasonOf(today))
  const [from, setFrom] = useState(saved.from ?? `${yearOf(today)}-01-01`)
  const [to, setTo] = useState(saved.to ?? today)
  useEffect(() => {
    const view: SummaryView = { tab, kind, year, month, season, from, to, compare }
    history.replaceState({ ...history.state, summary: view }, '')
  }, [tab, kind, year, month, season, from, to, compare])
  const [favoriteId, setFavoriteId] = useState<string | null>(null)
  const [template, setTemplate] = useState<Template>('e')
  const [format, setFormat] = useState<ExportFormat>('916')
  const [image, setImage] = useState<{ url: string; blob: Blob } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const period: Period = useMemo(() => {
    switch (kind) {
      case 'year':
        return { kind, year }
      case 'month':
        return { kind, year, month }
      case 'season':
        return { kind, ...season }
      case 'range':
        return { kind, from, to }
      case 'all':
        return { kind }
    }
  }, [kind, year, month, season, from, to])

  const summary = useMemo(() => (books && readings ? summarize(books, readings, period, today) : null), [books, readings, period, today])
  const favorite = summary?.favorites.find((b) => b.id === favoriteId) ?? summary?.favorites[0]
  const data = useMemo(() => (summary ? exportData(summary, period, favorite, today) : null), [summary, favorite?.id])
  // Los libros del periodo, una vez cada uno. Sus portadas se pintan por tandas (con «Siempre» son miles).
  const distinct = useMemo(() => [...new Map(summary?.entries.map((e) => [e.book.id, e.book])).values()], [summary])
  const read = useIncremental(distinct.length, `resumen|${JSON.stringify(period)}`)

  // El calendario son meses con fecha: sin ninguna, no se ofrece. «Géneros», con dos al menos.
  const templates = (Object.keys(TEMPLATES) as Template[]).filter(
    (k) => !data || (k === 'cal' ? data.rows.length > 0 : k === 'gen' ? data.genres.length >= 2 : true),
  )
  const chosen = templates.includes(template) ? template : 'e'

  // Solo si cambia lo que sale en la imagen se descarta la ya creada: las
  // escrituras en segundo plano (completar libros, portadas) no la borran.
  const fingerprint = JSON.stringify([data, format, chosen, settings.accent])
  const fingerprintRef = useRef(fingerprint)
  fingerprintRef.current = fingerprint
  useEffect(() => setImage(null), [fingerprint])
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.url)
    },
    [image],
  )

  if (!books || !readings || !summary || !data) return <main className="screen" aria-busy="true" />

  // ‹ › : el periodo anterior o el siguiente (nunca más allá de hoy).
  const thisYear = yearOf(today)
  const thisMonth = Number(today.slice(5, 7))
  const nowSeason = seasonOf(today)
  const atEnd =
    kind === 'month'
      ? year > thisYear || (year === thisYear && month >= thisMonth)
      : kind === 'season'
        ? season.year * 4 + season.season >= nowSeason.year * 4 + nowSeason.season
        : year >= thisYear
  const stepTo = (d: 1 | -1) => {
    if (kind === 'season') setSeason(stepSeason(season, d))
    else if (kind === 'month') {
      const m = month + d
      if (m < 1) (setMonth(12), setYear(year - 1))
      else if (m > 12) (setMonth(1), setYear(year + 1))
      else setMonth(m)
    } else setYear(year + d)
  }
  const stepLabel = kind === 'month' ? `${MONTHS[month - 1]} ${year}` : kind === 'season' ? seasonName(season) : String(year)

  const make = async () => {
    setBusy('Preparando la imagen…')
    // Si mientras se dibuja cambia el periodo, la plantilla o el formato, el resultado ya no vale.
    const started = fingerprint
    // El aviso cambia como mucho diez veces por segundo: con cada portada se repintaba todo el Resumen.
    let shown = 0
    try {
      const canvas = await renderSummary(
        data,
        format,
        settings.accent,
        undefined,
        (done, total) => {
          if (done < total && performance.now() - shown < 100) return
          shown = performance.now()
          setBusy(done < total ? `Descargando portadas: ${done} de ${total}` : 'Dibujando la imagen…')
        },
        chosen,
      )
      const blob = await new Promise<Blob>((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('Sin imagen'))), 'image/png'))
      if (started === fingerprintRef.current) setImage({ url: URL.createObjectURL(blob), blob })
    } catch (e) {
      console.error(e)
      toast({ message: 'No se ha podido crear la imagen. Inténtalo de nuevo.' })
    } finally {
      setBusy(null)
    }
  }

  const bars = buckets(summary)
  const max = Math.max(1, ...bars.map((b) => b.pages))
  const best = bars.reduce<(typeof bars)[number] | null>((b, x) => (x.pages > (b?.pages ?? 0) ? x : b), null)
  const byYear = bars[0]?.key.length === 4
  const label = exportPeriodLabel(period, summary)
  const slug = label
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const fileName = `incipit-${slug}-${chosen}-${format === '916' ? '9x16' : format === '45' ? '4x5' : '1x1'}.png`
  const file = image ? new File([image.blob], fileName, { type: 'image/png' }) : null
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })
  const previous = previousPeriod(period)
  const genres = byMainGenre(distinct)
  const withoutGenre = distinct.length - genres.reduce((s, g) => s + g.books.length, 0)
  let n = 1

  return (
    <main className="screen summary">
      <h1 className="page-title">{t.summary.title}</h1>

      <Segmented
        variant="wide"
        label={insightText.view}
        value={tab}
        onChange={setTab}
        options={(['summary', 'stats'] as const).map((v) => ({ value: v, label: insightText.tabs[v] }))}
      />

      <Section n={n++} title="Periodo" />
      <Segmented variant="wide" label="Periodo" value={kind} onChange={setKind} options={KINDS} />
      {/* Misma altura para todos los periodos: al cambiar, lo de abajo no se mueve. */}
      <div className="period-detail">
        {(kind === 'year' || kind === 'month' || kind === 'season') && (
          <div className="period-step">
            <button type="button" aria-label="Periodo anterior" onClick={() => stepTo(-1)}>
              ‹
            </button>
            <b className="num" aria-live="polite">
              {stepLabel}
            </b>
            <button type="button" aria-label="Periodo siguiente" disabled={atEnd} onClick={() => stepTo(1)}>
              ›
            </button>
          </div>
        )}
        {kind === 'range' && (
          <div className="period-range">
            <label>
              <span className="caps">Desde</span>
              <input type="date" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
            </label>
            <label>
              <span className="caps">Hasta</span>
              <input type="date" value={to} min={from} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} />
            </label>
          </div>
        )}
        {kind === 'all' && (
          <p className="period-all">
            {summary.books && !summary.dated ? (
              genreText.allUndated
            ) : (
              <>
                Desde el <span className="num">{formatDateDots(summary.from)}</span> hasta hoy
              </>
            )}
          </p>
        )}
      </div>

      <Section
        n={n++}
        title={label}
        aside={tab === 'stats' ? insightText.books(summary.books) : summary.books ? `${num(summary.pages)} págs.` : undefined}
      />
      {tab === 'stats' ? (
        <Insights
          books={books}
          readings={readings}
          period={period}
          today={today}
          label={label}
          previousLabel={previous ? exportPeriodLabel(previous, summary) : undefined}
          compare={compare}
          onCompare={setCompare}
          first={n}
        />
      ) : summary.books === 0 ? (
        <p className="empty">No terminaste ningún libro en este periodo.</p>
      ) : (
        <>
          <div className="summary-hero">
            <b className="num">{summary.books}</b>
            <span className="caps">{summary.books === 1 ? 'Libro leído' : t.summary.books}</span>
          </div>
          <dl className="facts facts-4">
            <div>
              <dt className="caps">{t.summary.pages}</dt>
              <dd className="num">{num(summary.pages)}</dd>
            </div>
            <div>
              <dt className="caps">{t.summary.average}</dt>
              <dd className="num">
                {summary.average === null ? '—' : summary.average.toLocaleString('es-ES', { maximumFractionDigits: 1 })}
              </dd>
            </div>
            <div>
              <dt className="caps">Países</dt>
              <dd className="num">{summary.countries.length}</dd>
            </div>
            <div>
              <dt className="caps">{t.summary.rereads}</dt>
              <dd className="num">{summary.rereads}</dd>
            </div>
          </dl>
          {summary.countries.length > 0 && (
            // Cuáles cuentan: el país donde nació cada autor (decisiones.md).
            <p className="note summary-countries">
              {summary.countries.length === 1 ? 'País' : 'Países'} de los autores (donde nacieron): {summary.countries.join(' · ')}
            </p>
          )}
          {summary.withoutPages > 0 && (
            <p className="note">
              {summary.withoutPages === 1
                ? 'Un libro no tiene número de páginas y no suma.'
                : `${summary.withoutPages} libros no tienen número de páginas y no suman.`}
            </p>
          )}

          {summary.undated > 0 && <p className="note">{genreText.undated(summary.undated)}</p>}

          {genres.length > 0 && (
            <>
              <Section n={n++} title={genreText.title} aside={genreText.bars} />
              {/* La lista abierta se cierra al cambiar de periodo. */}
              <BookBars key={`${summary.from}|${summary.to}`} bars={genres.map((g) => ({ key: g.id, label: genreName(g.id), books: g.books }))} />
              {withoutGenre > 0 && <p className="note">{genreText.without(withoutGenre)}</p>}
            </>
          )}

          {bars.length > 1 && (
            <>
              <Section n={n++} title={byYear ? 'Páginas por año' : 'Páginas por mes'} aside={best ? `mejor: ${best.label}` : undefined} />
              <div
                className="month-bars"
                style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }}
                role="img"
                aria-label={bars.map((b) => `${b.label}: ${b.pages} páginas`).join(', ')}
              >
                {bars.map((b) => (
                  <i
                    key={b.key}
                    className={b === best ? 'best' : ''}
                    style={{ height: `${b.pages ? Math.max(3, (b.pages / max) * 64) : 2}px` }}
                  />
                ))}
              </div>
              <div className="month-labels caps" style={{ gridTemplateColumns: `repeat(${bars.length}, 1fr)` }} aria-hidden="true">
                {bars.map((b) => (
                  <span key={b.key}>{bars.length > 14 && !byYear ? '' : b.letter}</span>
                ))}
              </div>
            </>
          )}

          {summary.favorites.length > 1 && (
            <>
              <Section n={n++} title="Favorito" aside="empate: elige" />
              <ul className="favorite-pick">
                {summary.favorites.map((b) => (
                  <li key={b.id}>
                    <button type="button" aria-pressed={b.id === favorite?.id} onClick={() => setFavoriteId(b.id)}>
                      <Cover book={b} />
                      <span>{b.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}

          <Section n={n++} title="Imagen para compartir" />
          <div className="export-controls">
            <Segmented
              label="Plantilla"
              value={chosen}
              onChange={setTemplate}
              options={templates.map((k) => ({ value: k, label: TEMPLATES[k] }))}
            />
            <Segmented
              label="Formato"
              value={format}
              onChange={setFormat}
              options={(Object.keys(FORMATS) as ExportFormat[]).map((f) => ({ value: f, label: FORMATS[f].name.split(' ')[1]! }))}
            />
          </div>
          <p className="note">
            {FORMATS[format].name}: {FORMATS[format].width} × {FORMATS[format].height} px, el doble de lo que usan las redes. Aguanta el
            zoom.
          </p>
          {!image ? (
            <div className="actions">
              <button type="button" className="btn btn-solid" disabled={!!busy} onClick={make}>
                {busy ? 'Creando la imagen…' : 'Crear la imagen'}
              </button>
              {busy && (
                <p className="note" role="status">
                  {busy}
                </p>
              )}
            </div>
          ) : (
            <>
              <img
                className="export-preview"
                src={image.url}
                alt={`Resumen de ${label}, plantilla ${TEMPLATES[chosen]}, formato ${FORMATS[format].name}`}
              />
              <div className="actions">
                {canShare && (
                  <button
                    type="button"
                    className="btn btn-solid"
                    onClick={() => navigator.share({ files: [file!], title: data.heading }).catch(() => undefined)}
                  >
                    Compartir
                  </button>
                )}
                <a className={canShare ? 'btn' : 'btn btn-solid'} href={image.url} download={fileName}>
                  Descargar
                </a>
              </div>
            </>
          )}

          <Section n={n++} title="Leídos" aside={distinct.length} />
          <ul className="cover-grid summary-covers">
            {distinct.slice(0, read.count).map((book) => (
              <li key={book.id}>
                <Link to={{ name: 'book', id: book.id }} aria-label={coverLabel(book)}>
                  <Cover book={book} />
                </Link>
              </li>
            ))}
            {read.more && <li ref={read.sentinel} className="list-sentinel" aria-hidden="true" />}
          </ul>
        </>
      )}
    </main>
  )
}
