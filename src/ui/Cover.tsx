import { useRef, useState } from 'react'
import { coverUrl, type CoverSize } from '../catalog/covers'

export interface CoverSource {
  /** Id del libro, si es de la biblioteca: lo usa la transición de la portada. */
  id?: string
  title: string
  authors: string[]
  coverId?: number
}

/**
 * El nombre de un enlace que es solo la portada: título, autor y, si se pinta encima, la nota. Sin
 * imagen (o mientras carga) eso es lo que se lee en la portada tipográfica, y el nombre tiene que
 * contenerlo (WCAG 2.5.3).
 */
export const coverLabel = (book: CoverSource, rating?: string): string =>
  [book.title, book.authors[0], rating].filter(Boolean).join(', ')

/** Si la imagen llega antes de esto, sale de la caché: se muestra sin fundido. */
const INSTANT_MS = 120

/** Una capa de imagen que aparece al cargar (con fundido solo si ha tardado, o si sustituye a otra portada). */
function Layer({
  src,
  eager,
  alwaysFade = false,
  onLoad,
  onError,
}: {
  src: string
  eager: boolean
  alwaysFade?: boolean
  onLoad: () => void
  onError: () => void
}) {
  const mounted = useRef(performance.now())
  const [state, setState] = useState<'loading' | 'instant' | 'fade'>('loading')
  const done = () => {
    if (state !== 'loading') return
    setState(!alwaysFade && performance.now() - mounted.current < INSTANT_MS ? 'instant' : 'fade')
    onLoad()
  }
  return (
    <img
      ref={(img) => {
        if (img?.complete && img.naturalWidth > 0) done()
      }}
      className={`cover-img ${state}${alwaysFade ? ' slow' : ''}`}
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
 *
 * Si cambia la portada (en Buscar, al llegar la edición en español), la
 * anterior se queda debajo hasta que la nueva aparece con un fundido, en vez
 * de pasar de golpe por la tipográfica.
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
  // La portada que se ve ahora, y la anterior (que queda debajo mientras llega la nueva).
  const [current, setCurrent] = useState<{ coverId?: number; loaded: boolean }>({ coverId: book.coverId, loaded: false })
  const [under, setUnder] = useState<number | null>(null)
  if (current.coverId !== book.coverId) {
    // Cambio de portada: la anterior, si ya se veía, se queda debajo.
    setUnder(current.coverId && loaded && !failed ? current.coverId : null)
    setCurrent({ coverId: book.coverId, loaded: false })
    setLoaded(false)
    setFailed(false)
  }
  const hasImage = !!book.coverId && !failed
  const done = () => setLoaded(true)
  return (
    <div
      className={`cover ${className}`}
      data-cover-book={book.id}
      {...(hasImage ? {} : { role: 'img', 'aria-label': `${book.title} (sin portada)` })}
    >
      {!loaded && (under === null || !hasImage) && (
        <div className="cover-empty" aria-hidden="true">
          {/* El espacio separa título y autor al leer el texto (no se ve: el contenedor es flex). */}
          <span className="cover-empty-title">{book.title}</span>{' '}
          <span className="cover-empty-author">{book.authors[0] ?? ''}</span>
        </div>
      )}
      {under !== null && hasImage && <img className="cover-img instant" src={coverUrl(under, size)} alt="" />}
      {hasImage && size === 'L' && (
        <Layer
          key={`m${book.coverId}`}
          src={coverUrl(book.coverId!, 'M')}
          eager
          alwaysFade={under !== null}
          onLoad={done}
          onError={() => undefined}
        />
      )}
      {hasImage && (
        <Layer
          key={`${size}${book.coverId}`}
          src={coverUrl(book.coverId!, size)}
          eager={eager}
          alwaysFade={under !== null}
          onLoad={done}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  )
}
