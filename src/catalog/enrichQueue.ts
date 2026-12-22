/**
 * Cola en segundo plano que completa con Wikidata y la BNE los libros que aún
 * no lo están (los que ya había, los importados y los añadidos). Despacio y
 * de dos en dos, para no cargar a Wikidata; sin conexión, espera.
 */
import { db } from '../db/db'
import { enrichBook } from './enrich'

let running: Promise<void> | null = null

/**
 * Hasta el 22-12-2026 no se leían los nombres «multilingües» de Wikidata y
 * sagas como «Harry Potter» se quedaban sin nombre: los libros completados
 * antes, sin saga, se repasan una vez.
 */
export const MUL_FIX = Date.UTC(2026, 11, 22, 20)

const pending = async () =>
  (await db.books.where('deleted').equals(0).toArray()).filter(
    (b) => (!b.enrichedAt || (b.enrichedAt < MUL_FIX && !b.series && b.workId)) && (b.workId || b.isbn) && b.match?.state !== 'pending',
  )

export function startEnrichment(): Promise<void> {
  running ??= run().finally(() => {
    running = null
  })
  return running
}

async function run(): Promise<void> {
  // Cada libro se intenta una vez por pasada (si falla, en la próxima).
  const tried = new Set<string>()
  const next = async () => (await pending()).filter((b) => !tried.has(b.id))
  let queue = await next()
  while (queue.length && navigator.onLine) {
    queue.forEach((b) => tried.add(b.id))
    const work = async () => {
      for (let b = queue.shift(); b && navigator.onLine; b = queue.shift()) {
        await enrichBook(b.id).catch(() => undefined)
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    await Promise.all([work(), work()])
    queue = navigator.onLine ? await next() : []
  }
}
