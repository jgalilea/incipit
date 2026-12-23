import { useEffect, useRef, useState } from 'react'

/**
 * Pinta una lista larga poco a poco: los primeros `step` elementos al momento
 * y el resto en tandas, según se acerca el final (con 1.000 libros, el estante
 * tardaba más de un segundo en pintarse entero). Vuelve al principio cuando
 * cambia `key` (otro filtro u orden). Devuelve cuántos pintar y la referencia
 * del centinela que hay que poner al final de la lista.
 */
/** Cuántos había pintados en cada lista: al volver de una ficha, «atrás» devuelve al mismo sitio. */
const remembered = new Map<string, number>()

export function useIncremental(total: number, key: string, step = 60) {
  const [shown, setShownRaw] = useState(() => remembered.get(key) ?? step)
  const setShown = (f: (n: number) => number) =>
    setShownRaw((n) => {
      const next = f(n)
      remembered.set(key, next)
      return next
    })
  const sentinel = useRef<HTMLLIElement>(null)
  const [lastKey, setLastKey] = useState(key)
  if (key !== lastKey) {
    setLastKey(key)
    setShownRaw(remembered.get(key) ?? step)
  }
  useEffect(() => {
    const el = sentinel.current
    if (!el || shown >= total) return
    // Con margen: la tanda siguiente está pintada antes de llegar al final.
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setShown((n) => n + step * 2), {
      rootMargin: '800px 0px',
    })
    io.observe(el)
    return () => io.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, total, step, key])
  return { count: Math.min(shown, total), sentinel, more: shown < total }
}
