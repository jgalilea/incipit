import { useState } from 'react'
import { restoreAutoGenres } from '../../catalog/enrich'
import { restore, updateBook } from '../../db/repo'
import { genreText } from '../../genreStrings'
import { GENRE_GROUPS, GENRES, genresOf, MAX_GENRES, type GenreId } from '../../lib/genres'
import type { Book } from '../../lib/model'
import { CloseButton } from '../../ui/CloseButton'
import { useToast } from '../../ui/Toast'

/** «Cambiar géneros» en la ficha: cada toque se guarda, y desde entonces nada automático los cambia. */
export function GenreEditor({ book, onClose }: { book: Book; onClose: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const selected = genresOf(book)

  const toggle = async (id: GenreId) => {
    const ids = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id].slice(0, MAX_GENRES)
    const undo = await updateBook(book.id, { genres: { ids, source: 'manual' } })
    toast({ message: genreText.saved, undo: () => restore(undo) })
  }

  const automatic = async () => {
    setBusy(true)
    setFailed(false)
    try {
      const undo = await restoreAutoGenres(book.id)
      if (undo) toast({ message: genreText.restored, undo: () => restore(undo) })
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="genre-editor">
      <div className="panel-head">
        <span className="caps">{genreText.title}</span>
        <CloseButton label={genreText.close} onClick={onClose} />
      </div>
      <p className="note">{genreText.hint}</p>
      {GENRE_GROUPS.map((group) => (
        <div key={group.id} role="group" aria-label={group.name}>
          <p className="caps genre-group">{group.name}</p>
          <div className="chips">
            {GENRES.filter((g) => g.group === group.id).map((g) => {
              const pressed = selected.includes(g.id)
              const main = selected[0] === g.id
              return (
                <button
                  key={g.id}
                  type="button"
                  className={main ? 'chip chip-main' : 'chip'}
                  aria-pressed={pressed}
                  aria-label={main ? genreText.main(g.name) : undefined}
                  disabled={!pressed && selected.length >= MAX_GENRES}
                  onClick={() => void toggle(g.id)}
                >
                  {g.name}
                </button>
              )
            })}
          </div>
        </div>
      ))}
      {book.genres?.source === 'manual' && (
        <button type="button" className="link-accent caps" disabled={busy} onClick={() => void automatic()}>
          {busy ? genreText.restoring : genreText.restore}
        </button>
      )}
      {failed && (
        <p className="error" role="alert">
          {genreText.restoreFailed}
        </p>
      )}
    </div>
  )
}
