import { useState } from 'react'
import { today } from '../../lib/dates'
import { ImportError, parseGoodreadsCsv, type GoodreadsRow } from '../../import/goodreads'
import { importRows, planImport, type ImportPlan } from '../../import/importer'
import { startMatchQueue } from '../../import/queue'
import { useImportStats } from '../../import/stats'
import { back, navigate } from '../../router'
import { STATUS_LABEL } from '../../strings'
import { Section } from '../../ui/Section'

const num = (n: number) => n.toLocaleString('es-ES')

/**
 * Importar de Goodreads: se elige el CSV, se enseña qué se va a traer (los
 * cómics y el manga, desmarcados) y la biblioteca aparece al momento. El
 * emparejamiento con el catálogo sigue en segundo plano.
 */
export function Import() {
  const [plan, setPlan] = useState<ImportPlan | null>(null)
  const [comics, setComics] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [imported, setImported] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const stats = useImportStats()

  const read = async (file: File) => {
    setError(null)
    setPlan(null)
    setImported(null)
    try {
      const rows = parseGoodreadsCsv(await file.text())
      setPlan(await planImport(rows))
      setComics(new Set())
    } catch (e) {
      setError(e instanceof ImportError ? e.message : 'No se ha podido leer el archivo. ¿Es el CSV que exporta Goodreads?')
    }
  }

  const run = async () => {
    if (!plan) return
    setBusy(true)
    try {
      const rows: GoodreadsRow[] = [...plan.books, ...plan.comics.filter((c) => comics.has(c.goodreadsId))]
      const n = await importRows(rows, today())
      setImported(n)
      setPlan(null)
      void startMatchQueue()
    } catch (e) {
      // Sin espacio en el dispositivo u otro fallo al guardar: se dice (antes se quedaba «importando» para siempre).
      console.error(e)
      setError(
        (e as Error)?.name === 'QuotaExceededError'
          ? 'No queda espacio en el dispositivo para guardar la biblioteca.'
          : 'No se ha podido guardar la importación. Inténtalo de nuevo.',
      )
    } finally {
      setBusy(false)
    }
  }

  const running = !!stats?.pending
  const showProgress = imported !== null || running || (stats && stats.total > 0 && !plan)

  return (
    <main className="screen">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'settings' })}>
          ← Ajustes
        </button>
      </nav>
      <h1 className="page-title">Importar de Goodreads</h1>

      {showProgress && stats && stats.total > 0 && (
        <>
          <Section
            n={1}
            title={running ? 'Buscando en el catálogo' : 'Importación'}
            aside={`${num(stats.total - stats.pending)} / ${num(stats.total)}`}
          />
          {imported !== null && (
            <p className="lead">
              Ya tienes {num(imported)} libros más en tu biblioteca. Mientras se buscan en el catálogo puedes seguir usando la app.
            </p>
          )}
          {running && (
            <div
              className="import-progress-bar big"
              role="progressbar"
              aria-label="Progreso de la búsqueda en el catálogo"
              aria-valuemin={0}
              aria-valuemax={stats.total}
              aria-valuenow={stats.total - stats.pending}
            >
              <i style={{ width: `${Math.round(((stats.total - stats.pending) / stats.total) * 100)}%` }} />
            </div>
          )}
          <dl className="facts">
            <div>
              <dt className="caps">Bien</dt>
              <dd className="num">{num(stats.good)}</dd>
            </div>
            <div>
              <dt className="caps">Para revisar</dt>
              <dd className="num">{num(stats.review)}</dd>
            </div>
            <div>
              <dt className="caps">Sin encontrar</dt>
              <dd className="num">{num(stats.notFound)}</dd>
            </div>
          </dl>
          {running ? (
            <p className="note">
              Open Library es lenta: unos cientos de libros pueden tardar varios minutos. Si cierras la app, sigue al volver.
            </p>
          ) : (
            <p className="note">Los libros sin encontrar se quedan con los datos de Goodreads y una portada tipográfica.</p>
          )}
          <div className="actions">
            {stats.review + stats.notFound > 0 && (
              <button type="button" className="btn btn-solid" onClick={() => navigate({ name: 'review' })}>
                Revisar ({num(stats.review + stats.notFound)})
              </button>
            )}
            <button type="button" className="btn" onClick={() => navigate({ name: 'library' })}>
              Ir a la biblioteca
            </button>
          </div>
        </>
      )}

      {!plan && (
        <>
          <Section n={showProgress && stats?.total ? 2 : 1} title="Tu exportación" />
          <ol className="steps">
            <li>
              En Goodreads, abre <b>My Books → Import and export</b> (goodreads.com/review/import) y pulsa <b>Export Library</b>.
            </li>
            <li>Descarga el archivo CSV que te ofrece y elígelo aquí.</li>
          </ol>
          <label className="btn btn-solid file-btn">
            Elegir el CSV de Goodreads
            <input type="file" accept=".csv,text/csv" onChange={(e) => e.target.files?.[0] && read(e.target.files[0])} />
          </label>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <p className="note">El archivo no sale de tu dispositivo. Al catálogo solo se envían el título, el autor y el ISBN.</p>
        </>
      )}

      {plan && (
        <>
          <Section n={1} title="Qué se va a importar" />
          <dl className="facts">
            <div>
              <dt className="caps">Libros</dt>
              <dd className="num">{num(plan.books.length)}</dd>
            </div>
            <div>
              <dt className="caps">Ya estaban</dt>
              <dd className="num">{num(plan.existing)}</dd>
            </div>
            <div>
              <dt className="caps">Cómics y manga</dt>
              <dd className="num">{num(plan.comics.length)}</dd>
            </div>
          </dl>
          <p className="note">
            {(['read', 'toRead', 'reading', 'abandoned'] as const)
              .map((s) => `${STATUS_LABEL[s]}: ${num(plan.books.filter((b) => b.status === s).length)}`)
              .join(' · ')}
          </p>

          {plan.comics.length > 0 && (
            <>
              <Section n={2} title="Cómics y manga" aside={`${comics.size} marcados`} />
              <p className="note">Incipit se centra en los libros: los cómics y el manga no se importan salvo que los marques.</p>
              <div className="actions tight">
                <button type="button" className="btn-small" onClick={() => setComics(new Set(plan.comics.map((c) => c.goodreadsId)))}>
                  Marcar todos
                </button>
                <button type="button" className="btn-small" onClick={() => setComics(new Set())}>
                  Ninguno
                </button>
              </div>
              <ul className="check-list">
                {plan.comics.map((c) => (
                  <li key={c.goodreadsId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={comics.has(c.goodreadsId)}
                        onChange={(e) => {
                          const next = new Set(comics)
                          if (e.target.checked) next.add(c.goodreadsId)
                          else next.delete(c.goodreadsId)
                          setComics(next)
                        }}
                      />
                      <span>
                        <b>{c.title}</b>
                        <small>{c.authors[0]}</small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="actions">
            <button type="button" className="btn btn-solid" disabled={busy || plan.books.length + comics.size === 0} onClick={run}>
              Importar {num(plan.books.length + comics.size)} libros
            </button>
            <button type="button" className="btn" onClick={() => setPlan(null)}>
              Cancelar
            </button>
          </div>
        </>
      )}
    </main>
  )
}
