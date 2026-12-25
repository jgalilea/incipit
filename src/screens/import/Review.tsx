import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo, useState } from 'react'
import { applyMatch } from '../../catalog/apply'
import { enrichBook } from '../../catalog/enrich'
import { resolveWork } from '../../catalog/search'
import { normalize } from '../../catalog/text'
import { db } from '../../db/db'
import { stamp, updateBook } from '../../db/repo'
import { startMatchQueue } from '../../import/queue'
import { missingData, needsReview } from '../../import/stats'
import { t } from '../../strings'
import type { Book } from '../../lib/model'
import { back } from '../../router'
import { Cover } from '../../ui/Cover'
import { Section } from '../../ui/Section'
import { Link } from '../../ui/TabBar'
import { WorkPicker } from './WorkPicker'

const LABEL = { medium: 'Confianza media', low: 'Confianza baja', notFound: 'Sin encontrar', error: 'Sin encontrar' } as const

/**
 * Revisar la importación: los emparejamientos de confianza media y baja, los
 * no encontrados (se quedan con los datos de Goodreads) y el idioma de cada
 * saga (español por defecto; interruptor para el original).
 */
export function Review() {
  const books = useLiveQuery(() => db.books.where('deleted').equals(0).toArray(), [])
  const [picking, setPicking] = useState<string | null>(null)
  // Los revisados en esta visita siguen a la vista (atenuados) hasta salir.
  const [seen, setSeen] = useState<string[]>([])

  const items = useMemo(() => (books ?? []).filter((b) => needsReview(b) || seen.includes(b.id)), [books, seen])
  // Con datos incompletos (y no dudosos: esos ya están arriba).
  const incomplete = useMemo(() => (books ?? []).filter((b) => !needsReview(b) && missingData(b).length), [books])

  const series = useMemo(() => {
    const groups = new Map<string, { name: string; books: Book[] }>()
    for (const b of books ?? []) {
      if (b.source !== 'goodreads' || !b.series) continue
      const k = normalize(b.series)
      const g = groups.get(k) ?? { name: b.series, books: [] }
      g.books.push(b)
      groups.set(k, g)
    }
    return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [books])

  if (!books) return <main className="screen" aria-busy="true" />

  const markReviewed = async (b: Book) => {
    setSeen((s) => [...s, b.id])
    await updateBook(b.id, { match: { ...b.match!, reviewed: true } })
  }

  const setSeriesLanguage = async (list: Book[], original: boolean) => {
    const language = original ? 'original' : 'es'
    // Se releen dentro de la transacción (los de la lista pueden estar viejos: la cola escribe sin parar).
    await db.transaction('rw', db.books, async () => {
      for (const old of list) {
        const b = await db.books.get(old.id)
        if (!b || b.deleted || b.editionPinned) continue
        await db.books.put({ ...b, language, match: { ...b.match!, state: 'pending' as const, attempts: 0 }, updatedAt: stamp() })
      }
    })
    void startMatchQueue()
  }

  const pending = items.filter((b) => !seen.includes(b.id)).length

  return (
    <main className="screen">
      <nav className="subnav caps">
        <button type="button" className="link" onClick={() => back({ name: 'import' })}>
          ← Importar
        </button>
      </nav>
      <h1 className="page-title">Revisar</h1>

      <Section n={1} title="Libros dudosos" aside={pending} />
      {items.length === 0 && <p className="empty">No queda nada por revisar.</p>}
      <ul className="review-list">
        {items.map((b) => {
          const done = seen.includes(b.id)
          const kind = b.match?.state === 'matched' ? b.match.confidence! : (b.match?.state as 'notFound' | 'error')
          return (
            <li key={b.id} className={done ? 'done' : ''}>
              <div className="review-row">
                <Cover book={b} className="review-cover" />
                <div>
                  <span className="tag caps">{done ? 'Revisado' : (LABEL[kind as keyof typeof LABEL] ?? '')}</span>
                  <h3>
                    <Link to={{ name: 'book', id: b.id }}>{b.title}</Link>
                  </h3>
                  <p>
                    {b.authors.join(', ')}
                    {b.publisher ? ` · ${b.publisher}` : ''}
                    {b.year ? `, ${b.year}` : ''}
                  </p>
                  {b.match?.sourceTitle && <p className="note">En Goodreads: {b.match.sourceTitle}</p>}
                </div>
              </div>
              {!done && picking !== b.id && (
                <div className="actions tight">
                  <button type="button" className="btn-small btn-solid" onClick={() => markReviewed(b)}>
                    {b.match?.state === 'matched' ? 'Está bien' : 'Dejarlo así'}
                  </button>
                  <button type="button" className="btn-small" onClick={() => setPicking(b.id)}>
                    {b.match?.state === 'matched' ? 'No es este' : 'Buscarlo'}
                  </button>
                </div>
              )}
              {picking === b.id && (
                <WorkPicker
                  initial={`${b.match?.sourceTitle?.replace(/\s*\(.*\)\s*$/, '') ?? b.title} ${b.match?.sourceAuthor ?? b.authors[0] ?? ''}`}
                  onCancel={() => setPicking(null)}
                  onPick={async (hit) => {
                    const m = await resolveWork(hit.workId, b.language)
                    if (!m) throw new Error('Sin obra')
                    setSeen((s) => [...s, b.id])
                    void enrichBook(await applyMatch(b.id, m, { reviewed: true, confidence: 'high', replaceManual: true })).catch(() => undefined)
                    setPicking(null)
                  }}
                />
              )}
            </li>
          )
        })}
      </ul>

      {incomplete.length > 0 && (
        <>
          <Section n={2} title={t.check.section} aside={incomplete.length} />
          <ul className="review-list">
            {incomplete.map((b) => (
              <li key={b.id}>
                <div className="review-row">
                  <Cover book={b} className="review-cover" />
                  <div>
                    <span className="tag caps">{t.check.tagIncomplete}</span>
                    <h3>
                      <Link to={{ name: 'book', id: b.id }}>{b.title}</Link>
                    </h3>
                    <p>{b.authors.join(', ')}</p>
                    <p className="note">{t.check.missingLine(missingData(b).map((m) => t.check.missing[m]))}</p>
                  </div>
                </div>
                <div className="actions tight">
                  <Link className="btn-small btn-solid" to={{ name: 'book', id: b.id }}>
                    {t.check.edit}
                  </Link>
                  <button type="button" className="btn-small" onClick={() => void updateBook(b.id, { dataReviewed: true })}>
                    {t.check.keep}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {series.length > 0 && (
        <>
          <Section n={incomplete.length > 0 ? 3 : 2} title="Idioma por saga" aside={series.length} />
          <p className="note">Cada saga se muestra en español si hay edición. Activa «Original» para pasarla a su idioma original.</p>
          <ul className="switch-list">
            {series.map((g) => {
              const original = g.books.every((b) => b.language === 'original')
              return (
                <li key={g.name}>
                  <span>
                    <b>{g.name}</b>
                    <small>{g.books.length === 1 ? '1 libro' : `${g.books.length} libros`}</small>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={original}
                    aria-label={`${g.name}: idioma original`}
                    className="switch"
                    onClick={() => setSeriesLanguage(g.books, !original)}
                  >
                    <span className="caps">Original</span>
                    <i />
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </main>
  )
}
