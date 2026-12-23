/**
 * Cuántos libros le quedan a la cola de completar (src/catalog/enrichQueue.ts),
 * para el aviso de la Biblioteca. Aparte y pequeño: la Biblioteca no carga el
 * catálogo para leerlo.
 */
let pending = 0
const listeners = new Set<() => void>()

export const getEnrichPending = (): number => pending

export function setEnrichPending(n: number): void {
  if (n === pending) return
  pending = n
  for (const fn of listeners) fn()
}

export function subscribeEnrichPending(fn: () => void): () => void {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
