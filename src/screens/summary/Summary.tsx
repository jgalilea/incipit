import { useEffect, useMemo, useState } from 'react'
import { useBooks, useReadingsByBook, useSettings } from '../../db/hooks'
import { today, yearOf } from '../../lib/dates'
import { summarize, type Period } from '../../lib/stats'
import { t } from '../../strings'
import { Cover } from '../../ui/Cover'
import { Section } from '../../ui/Section'
import { Segmented } from '../../ui/Segmented'
import { Link } from '../../ui/TabBar'
import { exportData } from '../../export/data'
import { FORMATS, renderSummary, type ExportFormat } from '../../export/render'

const num = (n: number) => n.toLocaleString('es-ES')

/**
 * Resumen del año en curso con la imagen para compartir (plantilla E).
 * El selector de periodos y las plantillas extra llegarán tras validar sus bocetos.
 */
export function Summary() {
  const books = useBooks()
  const readings = useReadingsByBook()
  const settings = useSettings()
  const year = yearOf(today())
  const period: Period = { kind: 'year', year }
  const [favoriteId, setFavoriteId] = useState<string | null>(null)
  const [format, setFormat] = useState<ExportFormat>('916')
  const [image, setImage] = useState<{ url: string; blob: Blob } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const summary = useMemo(() => (books && readings ? summarize(books, readings, period) : null), [books, readings, year])
  const favorite = summary?.favorites.find((b) => b.id === favoriteId) ?? summary?.favorites[0]

  // Lo que sale en la imagen. Solo si cambia se descarta la ya creada: las
  // escrituras en segundo plano (completar libros, portadas) no la borran.
  const data = useMemo(() => (summary ? exportData(summary, period, favorite) : null), [summary, favorite?.id])
  const fingerprint = JSON.stringify([data, format, settings.accent])
  useEffect(() => setImage(null), [fingerprint])
  useEffect(
    () => () => {
      if (image) URL.revokeObjectURL(image.url)
    },
    [image],
  )

  if (!summary) return <main className="screen" aria-busy="true" />

  const make = async () => {
    setBusy('Preparando la imagen…')
    try {
      const canvas = await renderSummary(data!, format, settings.accent, undefined, (done, total) =>
        setBusy(done < total ? `Descargando portadas: ${done} de ${total}` : 'Dibujando la imagen…'),
      )
      const blob = await new Promise<Blob>((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('Sin imagen'))), 'image/png'))
      setImage({ url: URL.createObjectURL(blob), blob })
    } finally {
      setBusy(null)
    }
  }

  const fileName = `incipit-${year}-${format === '916' ? '9x16' : format === '45' ? '4x5' : '1x1'}.png`
  const file = image ? new File([image.blob], fileName, { type: 'image/png' }) : null
  const canShare = !!file && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })

  return (
    <main className="screen summary">
      <h1 className="page-title">{t.summary.title}</h1>
      <Section n={1} title={`Tu ${year}`} />
      <div className="summary-hero">
        <b className="num">{summary.books}</b>
        <span className="caps">{t.summary.books}</span>
      </div>
      <dl className="facts facts-4">
        <div>
          <dt className="caps">{t.summary.pages}</dt>
          <dd className="num">{num(summary.pages)}</dd>
        </div>
        <div>
          <dt className="caps">{t.summary.average}</dt>
          <dd className="num">{summary.average === null ? '—' : summary.average.toLocaleString('es-ES', { maximumFractionDigits: 1 })}</dd>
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
      {summary.withoutPages > 0 && <p className="note">{summary.withoutPages === 1 ? 'Un libro no tiene número de páginas y no suma.' : `${summary.withoutPages} libros no tienen número de páginas y no suman.`}</p>}

      {summary.favorites.length > 1 && (
        <>
          <Section n={2} title="Favorito" aside="empate: elige" />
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

      {summary.books > 0 && (
        <>
          <Section n={summary.favorites.length > 1 ? 3 : 2} title="Imagen para compartir" />
          <Segmented
            label="Formato"
            value={format}
            onChange={setFormat}
            options={(Object.keys(FORMATS) as ExportFormat[]).map((f) => ({ value: f, label: FORMATS[f].name }))}
          />
          <p className="note">
            {FORMATS[format].width} × {FORMATS[format].height} px, el doble de lo que usan las redes: aguanta el zoom.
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
              <img className={`export-preview f-${format}`} src={image.url} alt={`Resumen de ${year} en formato ${FORMATS[format].name}`} />
              <div className="actions">
                {canShare && (
                  <button type="button" className="btn btn-solid" onClick={() => navigator.share({ files: [file!], title: `Mi ${year} en libros` }).catch(() => undefined)}>
                    Compartir
                  </button>
                )}
                <a className={canShare ? 'btn' : 'btn btn-solid'} href={image.url} download={fileName}>
                  Descargar
                </a>
              </div>
            </>
          )}
        </>
      )}

      {summary.entries.length > 0 && (
        <ul className="cover-grid summary-covers">
          {[...new Map(summary.entries.map((e) => [e.book.id, e.book])).values()].map((book) => (
            <li key={book.id}>
              <Link to={{ name: 'book', id: book.id }} aria-label={book.title}>
                <Cover book={book} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
