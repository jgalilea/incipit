import { useRef, useState } from 'react'
import { coverUrl, type CoverSize } from '../catalog/covers'

export interface CoverSource {
  /** Id del libro, si es de la biblioteca: lo usa la transición de la portada. */
  id?: string
  title: string
  authors: string[]
  coverId?: number
}

/** Si la imagen llega antes de esto, sale de la caché: se muestra sin fundido. */
const INSTANT_MS = 120

/** Una capa de imagen que aparece al cargar (con fundido solo si ha tardado). */
function Layer({ src, eager, onLoad, onError }: { src: string; eager: boolean; onLoad: () => void; onError: () => void }) {
  const mounted = useRef(performance.now())
  const [state, setState] = useState<'loading' | 'instant' | 'fade'>('loading')
  const done = () => {
    if (state !== 'loading') return
    setState(performance.now() - mounted.current < INSTANT_MS ? 'instant' : 'fade')
    onLoad()
  }
  return (
    <img
      ref={(img) => {
        if (img?.complete && img.naturalWidth > 0) done()
      }}
      className={`cover-img ${state}`}
      src={src}
      alt=""
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onLoad={done}
      onError={onError}
    />
  )
}

/**
 * Portada del libro. Mientras la imagen carga (Open Library puede tardar
 * segundos), y si no hay o falla, se ve la portada tipográfica: título y
 * autor sobre negro, como en el boceto. La imagen aparece encima al llegar.
 *
 * La grande (L) lleva debajo la mediana (M), que casi siempre está ya en
 * caché (se descarga por adelantado): así la ficha no pasa por la tipográfica.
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
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const hasImage = !!book.coverId && !failed
  return (
    <div
      className={`cover ${className}`}
      data-cover-book={book.id}
      {...(hasImage ? {} : { role: 'img', 'aria-label': `${book.title} (sin portada)` })}
    >
      {!loaded && (
        <div className="cover-empty" aria-hidden="true">
          <span className="cover-empty-title">{book.title}</span>
          <span className="cover-empty-author">{book.authors[0] ?? ''}</span>
        </div>
      )}
      {hasImage && size === 'L' && (
        <Layer src={coverUrl(book.coverId!, 'M')} eager onLoad={() => setLoaded(true)} onError={() => undefined} />
      )}
      {hasImage && (
        <Layer key={size} src={coverUrl(book.coverId!, size)} eager={eager} onLoad={() => setLoaded(true)} onError={() => setFailed(true)} />
      )}
    </div>
  )
}
