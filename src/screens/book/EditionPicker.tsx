import { useEffect, useState } from 'react'
import { editionFields, applyMatch } from '../../catalog/apply'
import { rankEditions, toEdition, type Candidate } from '../../catalog/edition'
import { editionLanguage } from '../../catalog/language'
import { getEditions } from '../../catalog/openLibrary'
import { resolveWork } from '../../catalog/search'
import { db } from '../../db/db'
import { useSettings } from '../../db/hooks'
import { EDITION_FIELDS } from '../../lib/groups'
import { noMarks } from '../../lib/manual'
import { updateBook } from '../../db/repo'
import type { Book } from '../../lib/model'
import { t } from '../../strings'
import { editionsText, searchText } from '../../searchStrings'
import { Cover } from '../../ui/Cover'
import { CloseButton } from '../../ui/CloseButton'

const LANG_NAME: Record<string, string> = {
  spa: 'Español',
  eng: 'Inglés',
  cat: 'Catalán',
  baq: 'Euskera',
  glg: 'Gallego',
  fre: 'Francés',
  ger: 'Alemán',
  ita: 'Italiano',
  por: 'Portugués',
  jpn: 'Japonés',
}

/**
 * Lista de ediciones de una obra para elegir una: las del idioma pedido
 * primero, ordenadas con las mismas reglas que la edición principal. La usan
 * la ficha y el detalle de Buscar (para elegir la edición antes de añadirla).
 */
export function EditionList({
  workId,
  authors,
  language,
  currentId,
  onChoose,
}: {
  workId: string
  authors: string[]
  language: Book['language']
  currentId?: string
  onChoose: (c: Candidate) => void
}) {
  const [list, setList] = useState<Candidate[] | null>(null)
  const [shown, setShown] = useState(20)
  const [error, setError] = useState(false)
  const { country } = useSettings()

  useEffect(() => {
    let alive = true
    getEditions(workId, { persist: true })
      .then((eds) => {
        if (!alive) return
        const lang = language === 'original' ? undefined : 'spa'
        const first = lang ? rankEditions(eds, lang, country) : []
        const firstKeys = new Set(first.map((c) => c.edition.key))
        const rest = eds
          .filter((e) => !firstKeys.has(e.key))
          .map((e) => ({ edition: e, score: 0, flags: [], language: editionLanguage(e) }))
        setList([...first, ...rest])
      })
      .catch(() => alive && setError(true))
    return () => {
      alive = false
    }
  }, [workId, language, country])

  return (
    <>
      {error && <p className="error">{searchText.error}</p>}
      {!list && !error && <p className="note">{editionsText.loading}</p>}
      {list && list.length === 0 && <p className="note">{editionsText.none}</p>}
      {list && (
        <ul className="hits compact">
          {list.slice(0, shown).map((c) => {
            const e = toEdition(c.edition, workId)
            const current = e.id === currentId
            return (
              <li key={e.id}>
                <button type="button" className="hit" aria-current={current || undefined} onClick={() => onChoose(c)}>
                  <Cover book={{ title: e.title, authors, coverId: e.coverId }} className="hit-cover" />
                  <span>
                    <b>{e.title}</b>
                    <small>
                      {[e.publisher, e.year, e.pages && `${e.pages} págs.`, LANG_NAME[e.language ?? ''] ?? e.language, e.format]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <span className="caps hit-tag">{current ? editionsText.current : editionsText.choose}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {list && list.length > shown && (
        <button type="button" className="btn-small" onClick={() => setShown(shown + 40)}>
          {editionsText.more}
        </button>
      )}
    </>
  )
}

/**
 * «Cambiar edición» en la ficha. Elegir una la fija: la app no la vuelve a cambiar.
 */
export function EditionPicker({ book, onClose }: { book: Book; onClose: () => void }) {
  const choose = async (c: Candidate) => {
    await db.editions.put(toEdition(c.edition, book.workId!))
    // Elegir la edición es pedir sus datos: también sobre lo escrito a mano.
    await updateBook(book.id, { ...editionFields(c, book.workId!), editionPinned: true, ...noMarks(EDITION_FIELDS) })
    onClose()
  }

  return (
    <div className="edition-picker">
      <div className="panel-head">
        <span className="caps">{editionsText.title}</span>
        <CloseButton label={t.closeLabels.editions} onClick={onClose} />
      </div>
      <p className="note">{editionsText.intro}</p>
      {book.editionPinned && (
        <button
          type="button"
          className="btn-small"
          onClick={async () => {
            await updateBook(book.id, { editionPinned: false })
            const m = await resolveWork(book.workId!, book.language)
            if (m) await applyMatch(book.id, m, { replaceManual: true })
            onClose()
          }}
        >
          {editionsText.automatic}
        </button>
      )}
      <EditionList workId={book.workId!} authors={book.authors} language={book.language} currentId={book.editionId} onChoose={choose} />
    </div>
  )
}
