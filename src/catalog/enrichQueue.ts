/**
 * Cola en segundo plano que completa con Wikidata y la BNE los libros que aún
 * no lo están (los que ya había, los importados y los añadidos). Despacio y
 * de dos en dos, para no cargar a Wikidata; sin conexión, espera.
 */
import { db } from '../db/db'
import { enrichBook } from './enrich'
import { needsEnrichment } from './enrichState'

let running: Promise<void> | null = null

const pending = async () => (await db.books.where('deleted').equals(0).toArray()).filter(needsEnrichment)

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
        // De fondo: deja sitio a Buscar y a la ficha previa (src/catalog/openLibrary.ts).
        await enrichBook(b.id, { background: true }).catch(() => undefined)
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    await Promise.all([work(), work()])
    queue = navigator.onLine ? await next() : []
  }
}
