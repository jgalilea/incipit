/**
 * La portada se desplaza de la lista a la ficha (y de vuelta) al abrir un
 * libro: así se ve qué libro se ha abierto y de dónde se viene. Usa la API
 * de transiciones de vista del navegador. Solo se mueve la portada; el resto
 * de la pantalla cambia al instante (ver components.css).
 *
 * Si el navegador no la tiene, o el sistema pide reducir el movimiento, el
 * cambio es instantáneo, como siempre.
 */
import { flushSync } from 'react-dom'

const NAME = 'book-cover'

/** Libro de la última transición: al volver atrás, su portada regresa a la lista. */
let lastBook: string | null = null

export function coverTransitionsEnabled(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof document.startViewTransition === 'function' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

const visible = (el: Element) => {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight
}

/** La portada de ese libro en pantalla (la que se ve, si hay varias). */
function findCover(bookId: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-cover-book="${CSS.escape(bookId)}"]`)]
  return all.find(visible) ?? null
}

function clearNames() {
  document.querySelectorAll<HTMLElement>('[data-cover-book]').forEach((el) => (el.style.viewTransitionName = ''))
}

/**
 * Hace el cambio de pantalla `update` con la portada de `bookId` volando de
 * su sitio actual (`source`, o la que se vea) a su sitio en la pantalla nueva.
 */
export function withCoverTransition(bookId: string | null, update: () => void, source?: HTMLElement | null): void {
  const from = bookId && coverTransitionsEnabled() ? (source && visible(source) ? source : findCover(bookId)) : null
  if (!bookId || !from) {
    update()
    return
  }
  lastBook = bookId
  clearNames()
  from.style.viewTransitionName = NAME
  const t = document.startViewTransition(() => {
    from.style.viewTransitionName = ''
    // La pantalla nueva se pinta ya (las pantallas están precargadas y los datos, en memoria).
    flushSync(update)
    const to = findCover(bookId)
    if (to) to.style.viewTransitionName = NAME
  })
  void t.finished.finally(clearNames)
}

/** Al volver atrás, la portada del último libro abierto regresa a su sitio. */
export function backTransition(update: () => void): void {
  withCoverTransition(lastBook, update)
}
