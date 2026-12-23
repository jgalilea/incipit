/**
 * Cola en segundo plano que completa con Wikidata y la BNE los libros que aún
 * no lo están (los que ya había, los importados y los añadidos). Sin conexión,
 * espera.
 *
 * Lo más despacio posible con Wikidata (pedido por el usuario el 24-12-2026,
 * después de que Wikimedia bloqueara su Brave por «tráfico automático»):
 * - de 20 en 20 libros, una sola consulta para todos los que Wikidata enlaza con
 *   Open Library; solo los que no, una a una (por autor y título);
 * - un libro detrás de otro, y lo de fondo con Wikidata como mucho una consulta
 *   cada 3 s (src/catalog/openLibrary.ts);
 * - si Wikidata no responde, la pasada se para y se deja para otra (sin insistir).
 * La Biblioteca avisa mientras quedan libros (src/catalog/enrichProgress.ts).
 */
import { db } from '../db/db'
import { enrichBook } from './enrich'
import { setEnrichPending } from './enrichProgress'
import { needsEnrichment } from './enrichState'
import { wikidataForWorks, WORKS_PER_QUERY } from './wikidata'
import type { WikidataInfo } from './wikidata'

let running: Promise<void> | null = null

/** Pausa entre libros (las pruebas la ponen a 0). */
export const queueTiming = { pauseMs: 250 }

/** Sin conexión se espera; si el entorno no lo sabe (Node), cuenta como conectado. */
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false

const pending = async () => (await db.books.where('deleted').equals(0).toArray()).filter(needsEnrichment)

export function startEnrichment(): Promise<void> {
  running ??= run().finally(() => {
    running = null
    setEnrichPending(0)
  })
  return running
}

async function run(): Promise<void> {
  // Cada libro se intenta una vez por pasada (si falla, en la próxima).
  const tried = new Set<string>()
  const next = async () => (await pending()).filter((b) => !tried.has(b.id))
  let queue = await next()
  while (queue.length && online()) {
    const chunk = queue.splice(0, WORKS_PER_QUERY)
    chunk.forEach((b) => tried.add(b.id))
    setEnrichPending(queue.length + chunk.length)
    const works = chunk.map((b) => b.workId).filter((w): w is string => !!w)
    let known: Map<string, WikidataInfo> | undefined
    if (works.length) {
      try {
        known = await wikidataForWorks(works, { background: true })
      } catch {
        // Wikidata no responde (o rechaza): se deja para otra pasada, sin insistir con estos ni con los demás.
        return
      }
    }
    for (const [i, b] of chunk.entries()) {
      if (!online()) return
      await enrichBook(b.id, { background: true }, known).catch(() => undefined)
      setEnrichPending(queue.length + chunk.length - i - 1)
      await new Promise((r) => setTimeout(r, queueTiming.pauseMs))
    }
    if (!queue.length) queue = online() ? await next() : []
  }
}
