/**
 * Cola en segundo plano que completa con Wikidata y la BNE los libros que aún
 * no lo están (los que ya había, los importados y los añadidos). Sin conexión,
 * espera.
 *
 * Lo más despacio posible con Wikidata (pedido por el usuario el 24-12-2026,
 * después de que Wikimedia bloqueara su Brave por «tráfico automático»):
 * - de 20 en 20 libros: una consulta para todos los que Wikidata enlaza con Open
 *   Library y, para los demás, otra con las obras de sus autores y otra con los datos
 *   de las encontradas por título (antes, dos consultas por libro);
 * - los géneros, con una consulta para hasta 50 libros (solo los nunca completados);
 * - un libro detrás de otro, y lo de fondo con Wikidata como mucho una consulta
 *   cada 3 s (src/catalog/openLibrary.ts);
 * - si Wikidata no responde o rechaza al navegador, la pasada se para y se deja para otra;
 * - un libro que no se pudo completar se vuelve a intentar como mucho una vez al día (se
 *   apunta en este dispositivo, sin sincronizar), no en cada apertura de la app.
 * La Biblioteca avisa mientras quedan libros (src/catalog/enrichProgress.ts).
 */
import { db } from '../db/db'
import type { Book } from '../lib/model'
import { authorQidsOf, enrichBook } from './enrich'
import { setEnrichPending } from './enrichProgress'
import { needsEnrichment, wantsGenres } from './enrichState'
import { loadTried, RETRY_AFTER, saveTried, triedKey, type Tried } from './enrichTried'
import { SPARQL_LIMITS } from './sparql'
import { wikidataByAuthors, wikidataForWorks, wikidataGenres, wikidataRejected, WORKS_PER_QUERY } from './wikidata'
import { splitTitle } from './text'
import type { WikidataInfo } from './wikidata'

export { RETRY_AFTER }

let running: Promise<void> | null = null

/** Pausa entre libros (las pruebas la ponen a 0). */
export const queueTiming = { pauseMs: 250 }

/** Sin conexión se espera; si el entorno no lo sabe (Node), cuenta como conectado. */
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false

const pending = async (tried: Tried) =>
  (await db.books.where('deleted').equals(0).toArray()).filter(
    (b) => needsEnrichment(b) && !(Date.now() - (tried[triedKey(b)] ?? 0) < RETRY_AFTER),
  )

export function startEnrichment(): Promise<void> {
  running ??= run().finally(() => {
    running = null
    setEnrichPending(0)
  })
  return running
}

async function run(): Promise<void> {
  if (wikidataRejected()) return
  const triedAt = await loadTried()
  // Cada libro se intenta una vez por pasada (y, si falla, como mucho una vez al día).
  const tried = new Set<string>()
  // Las obras de cada autor, para toda la pasada: un autor con libros en varias tandas se pide una vez.
  const authorRows: Parameters<typeof wikidataByAuthors>[2] = new Map()
  const next = async () => (await pending(triedAt)).filter((b) => !tried.has(b.id))
  let queue = await next()
  while (queue.length && online()) {
    // De 50 en 50 (los géneros de todos, en una consulta) y, dentro, lo demás de 20 en 20.
    const block = queue.splice(0, SPARQL_LIMITS.genres)
    setEnrichPending(queue.length + block.length)
    const known = new Map<string, WikidataInfo | null>()
    const ready: Book[] = []
    let stop = false
    for (let from = 0; from < block.length && !stop; from += WORKS_PER_QUERY) {
      const chunk = block.slice(from, from + WORKS_PER_QUERY)
      chunk.forEach((b) => tried.add(b.id))
      try {
        await lookUp(chunk, known, authorRows)
        ready.push(...chunk)
      } catch {
        // Wikidata no responde (o rechaza): se deja para otra pasada, sin insistir con estos ni con los demás.
        stop = true
      }
    }
    const items = ready.filter(wantsGenres).flatMap((b) => known.get(b.workId ?? '')?.item ?? [])
    let genres: Map<string, string[]> | null = new Map()
    if (items.length) {
      try {
        genres = await wikidataGenres(items, { background: true })
      } catch {
        // Sin sus géneros no se dan por completados; con los demás no se insiste.
        genres = null
        stop = true
      }
    }
    for (const [i, b] of ready.entries()) {
      if (!online()) return
      await enrichBook(b.id, { background: true }, b.workId ? known : undefined, genres).catch(() => undefined)
      triedAt[triedKey(b)] = Date.now()
      await saveTried({ [triedKey(b)]: triedAt[triedKey(b)]! })
      setEnrichPending(queue.length + ready.length - i - 1)
      // Si a mitad de pasada Wikidata empieza a rechazar al navegador, se para.
      if (wikidataRejected()) return
      await new Promise((r) => setTimeout(r, queueTiming.pauseMs))
    }
    if (stop) return
    if (!queue.length) queue = online() ? await next() : []
  }
}

/** Lo de Wikidata de una tanda de libros (con sus obras), en `known`. */
async function lookUp(
  chunk: Book[],
  known: Map<string, WikidataInfo | null>,
  authorRows: Parameters<typeof wikidataByAuthors>[2],
): Promise<void> {
  const works = chunk.map((b) => b.workId).filter((w): w is string => !!w)
  if (!works.length) return
  const linked = await wikidataForWorks(works, { background: true })
  for (const [w, info] of linked) known.set(w, info)
  // Las que no tienen enlace directo, todas juntas por autor y título.
  const unlinked = chunk.filter((b) => b.workId && !linked.has(b.workId))
  if (!unlinked.length) return
  const byAuthor = await Promise.all(
    unlinked.map(async (b) => {
      // Si Open Library falla con la obra o algún autor, este libro no entra: va por su cuenta al
      // completarlo y, si vuelve a fallar, queda pendiente para otro día (no como «no está»).
      const found = await authorQidsOf(b.workId!, { background: true }).catch(() => null)
      if (!found?.complete) return null
      const titles = [b.title, b.match?.sourceTitle ? splitTitle(b.match.sourceTitle).title : '', found.title ?? ''].filter(Boolean)
      return { workId: b.workId!, authorQids: found.qids, titles }
    }),
  )
  const ready = byAuthor.filter((w) => w !== null)
  if (ready.length) for (const [w, info] of await wikidataByAuthors(ready, { background: true }, authorRows)) known.set(w, info)
}
