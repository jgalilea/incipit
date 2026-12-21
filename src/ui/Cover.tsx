import { useState } from 'react'
import { coverUrl, type CoverSize } from '../catalog/covers'

export interface CoverSource {
  title: string
  authors: string[]
  coverId?: number
}

/**
 * Portada del libro. Si no hay, o no carga, se dibuja la portada tipográfica
 * de respaldo (título y autor sobre negro), como en el boceto.
 */
export function Cover({
  book,
  size = 'M',
  className = '',
  eager = false,
}: {
  book: CoverSource
  size?: CoverSize
  className?: string
  eager?: boolean
}) {
  const [failed, setFailed] = useState(false)
  if (!book.coverId || failed) {
    return (
      <div className={`cover cover-empty ${className}`} role="img" aria-label={`${book.title} (sin portada)`}>
        <span className="cover-empty-title">{book.title}</span>
        <span className="cover-empty-author">{book.authors[0] ?? ''}</span>
      </div>
    )
  }
  return (
    <img
      className={`cover ${className}`}
      src={coverUrl(book.coverId, size)}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
    />
  )
}
