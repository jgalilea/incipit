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
import { needsEnrichment } from './enrichState'
import { wikidataByAuthors, wikidataForWorks, wikidataRejected, WORKS_PER_QUERY } from './wikidata'
import { splitTitle } from './text'
import type { WikidataInfo } from './wikidata'

let running: Promise<void> | null = null

/** Pausa entre libros (las pruebas la ponen a 0). */
export const queueTiming = { pauseMs: 250 }

/** Sin conexión se espera; si el entorno no lo sabe (Node), cuenta como conectado. */
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false

/** Cada cuánto se vuelve a intentar un libro que no se pudo completar. */
export const RETRY_AFTER = 24 * 3600_000
const TRIED_KEY = 'enrichTried'

/** Cuándo se intentó cada libro (con su obra y edición: si cambian, es otro intento). */
type Tried = Record<string, number>
const triedKey = (b: Book) => `${b.id}|${b.workId ?? ''}|${b.editionId ?? ''}|${b.isbn ?? ''}`
const loadTried = async (): Promise<Tried> => ((await db.meta.get(TRIED_KEY))?.value as Tried | undefined) ?? {}
async function saveTried(tried: Tried): Promise<void> {
  const keep = Date.now() - 2 * RETRY_AFTER
  await db.meta.put({ key: TRIED_KEY, value: Object.fromEntries(Object.entries(tried).filter(([, t]) => t > keep)) })
}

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
    const chunk = queue.splice(0, WORKS_PER_QUERY)
    chunk.forEach((b) => tried.add(b.id))
    setEnrichPending(queue.length + chunk.length)
    const works = chunk.map((b) => b.workId).filter((w): w is string => !!w)
    let known: Map<string, WikidataInfo | null> | undefined
    if (works.length) {
      try {
        known = await wikidataForWorks(works, { background: true })
        // Las que no tienen enlace directo, todas juntas por autor y título.
        const unlinked = chunk.filter((b) => b.workId && !known!.has(b.workId))
        if (unlinked.length) {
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
      } catch {
        // Wikidata no responde (o rechaza): se deja para otra pasada, sin insistir con estos ni con los demás.
        return
      }
    }
    for (const [i, b] of chunk.entries()) {
      if (!online()) return
      await enrichBook(b.id, { background: true }, known).catch(() => undefined)
      triedAt[triedKey(b)] = Date.now()
      await saveTried(triedAt)
      setEnrichPending(queue.length + chunk.length - i - 1)
      // Si a mitad de pasada Wikidata empieza a rechazar al navegador, se para.
      if (wikidataRejected()) return
      await new Promise((r) => setTimeout(r, queueTiming.pauseMs))
    }
    if (!queue.length) queue = online() ? await next() : []
  }
}
