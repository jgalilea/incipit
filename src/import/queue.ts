/**
 * Cola de emparejamiento en segundo plano: busca en Open Library cada libro
 * con el emparejamiento pendiente, de cuatro en cuatro.
 *
 * Es reanudable: el estado de cada libro vive en IndexedDB (`match.state`),
 * así que si se cierra la app, al volver a abrirla se sigue por donde iba
 * (y las respuestas ya pedidas están en caché). La app se puede usar mientras.
 * Sin conexión, espera a que vuelva.
 */
import { db } from '../db/db'
import { loadSettings } from '../db/settings'
import { stamp } from '../db/repo'
import { applyMatch, editionFields, switchEdition } from '../catalog/apply'
import { checkCover } from '../catalog/covers'
import { originalLanguage, writtenLanguage, publisherKey, rankEditions } from '../catalog/edition'
import { matchBook } from '../catalog/match'
import { CatalogError, getEditions } from '../catalog/openLibrary'
import { normalize } from '../catalog/text'
import { startEnrichment } from '../catalog/enrichQueue'
import { withoutManual } from '../lib/manual'
import { automatic } from '../sync/clocks'
import type { Book } from '../lib/model'

const WORKERS = 4
const MAX_ATTEMPTS = 3

let running: Promise<void> | null = null

/** Arranca la cola si hay libros pendientes (no hace nada si ya está en marcha). */
export function startMatchQueue(): Promise<void> {
  running ??= run().finally(() => {
    running = null
  })
  return running
}

const pendingBooks = async () => (await db.books.where('match.state').equals('pending').toArray()).filter((b) => !b.deleted)

async function waitOnline(): Promise<void> {
  if (navigator.onLine) return
  await new Promise<void>((resolve) => window.addEventListener('online', () => resolve(), { once: true }))
}

async function run(): Promise<void> {
  let queue = await pendingBooks()
  if (!queue.length) return
  const touchedSeries = new Set<string>()
  while (queue.length) {
    const work = async () => {
      for (let book = queue.shift(); book; book = queue.shift()) {
        await waitOnline()
        await processBook(book)
        if (book.series) touchedSeries.add(normalize(book.series))
      }
    }
    await Promise.all(Array.from({ length: WORKERS }, work))
    // Pueden haber llegado más (otra importación, un cambio de idioma).
    queue = await pendingBooks()
  }
  await unifySeries(touchedSeries)
  void startEnrichment()
}

export async function processBook(book: Book): Promise<void> {
  try {
    const out = await matchBook(
      {
        title: book.title,
        author: book.authors[0] ?? '',
        isbn: book.isbn,
        originalYear: book.originalYear,
        seriesIndex: book.seriesIndex,
        workId: book.workId,
        language: book.language,
        country: (await loadSettings()).country,
      },
      // De fondo: una importación grande no deja a Buscar sin sitio (src/catalog/openLibrary.ts).
      { background: true },
    )
    if (out.found) {
      await applyMatch(book.id, out, { automatic: true })
    } else {
      await setMatch(book.id, { state: 'notFound' })
    }
  } catch (err) {
    const attempts = (book.match?.attempts ?? 0) + 1
    // Sin conexión no cuenta como intento: se queda pendiente.
    if ((err as { kind?: string }).kind === 'offline') return
    await setMatch(book.id, { state: attempts >= MAX_ATTEMPTS ? 'error' : 'pending', attempts })
  }
}

async function setMatch(id: string, match: Partial<NonNullable<Book['match']>>): Promise<void> {
  await db.transaction('rw', db.books, async () => {
    const b = await db.books.get(id)
    if (b) await db.books.put(automatic({ ...b, match: { ...b.match!, ...match }, updatedAt: stamp() }))
  })
}

/**
 * Sagas: todos los tomos con la misma editorial cuando se pueda. Se elige la
 * editorial que más tomos cubre y, en cada tomo, su mejor edición de esa
 * editorial, pero solo entre ediciones casi tan buenas como la elegida (sin
 * perder país, portada ni formato): unificar no puede empeorar un tomo.
 * Usa las ediciones ya guardadas en caché: no hace consultas nuevas.
 *
 * El que cambia de edición queda sin completar, para que se pregunte a la BNE por la nueva (si falla,
 * se reintenta como cualquier otro). Con `keepCompleted` no: quien llama lo pregunta él (recountry.ts).
 */
export async function unifySeries(seriesKeys?: Set<string>, opts: { onlySpanish?: boolean; keepCompleted?: boolean } = {}): Promise<void> {
  const books = (await db.books.where('deleted').equals(0).toArray()).filter(
    (b) => b.series && b.workId && !b.editionPinned && b.match?.state === 'matched' && !(opts.onlySpanish && b.language === 'original'),
  )
  const { country } = await loadSettings()
  const groups = new Map<string, Book[]>()
  for (const b of books) {
    const key = normalize(b.series!)
    if (seriesKeys && !seriesKeys.has(key)) continue
    groups.set(key, [...(groups.get(key) ?? []), b])
  }
  for (const volumes of groups.values()) {
    if (volumes.length < 2) continue
    const near = new Map<string, ReturnType<typeof rankEditions>>()
    for (const v of volumes) {
      // Uno que falla se queda como está y no detiene a los demás (sin conexión, sí se para todo).
      let editions: Awaited<ReturnType<typeof getEditions>>
      try {
        editions = await getEditions(v.workId!, { persist: true })
      } catch (e) {
        if (e instanceof CatalogError && (e.kind === 'offline' || e.kind === 'aborted')) throw e
        continue
      }
      const lang = v.language === 'original' ? (writtenLanguage(editions) ?? originalLanguage(editions) ?? 'eng') : 'spa'
      const ranked = rankEditions(editions, lang, country)
      // Las portadas que ya se sabe que no valen pierden sus puntos.
      for (const c of ranked) {
        const id = c.edition.covers?.[0]
        if (id && id > 0 && !(await checkCover(id))) {
          c.score -= 3
          c.edition = { ...c.edition, covers: [] }
        }
      }
      ranked.sort((a, b) => b.score - a.score)
      const best = ranked[0]
      near.set(v.id, best ? ranked.filter((c) => c.score >= best.score - 1) : [])
    }
    const coverage = new Map<string, number>()
    for (const list of near.values()) {
      for (const p of new Set(list.map((c) => publisherKey(c.edition.publishers?.[0])).filter(Boolean))) {
        coverage.set(p, (coverage.get(p) ?? 0) + 1)
      }
    }
    const [winner, n] = [...coverage.entries()].sort((a, b) => b[1] - a[1])[0] ?? []
    if (!winner || !n || n < 2) continue
    for (const v of volumes) {
      const pick = near.get(v.id)?.find((c) => publisherKey(c.edition.publishers?.[0]) === winner)
      if (!pick || publisherKey(v.publisher) === winner) continue
      // Se relee dentro de la transacción: entre la lectura de arriba y aquí han podido pasar
      // segundos (comprobación de portadas) y el usuario o el enriquecimiento haber cambiado el libro.
      await db.transaction('rw', db.books, async () => {
        const cur = await db.books.get(v.id)
        if (!cur || cur.deleted || cur.editionPinned || cur.workId !== v.workId || cur.editionId !== v.editionId || cur.series !== v.series) return
        const fields = switchEdition(cur, editionFields(pick, v.workId!))
        const next = { ...cur, ...withoutManual(cur, fields), ...(opts.keepCompleted ? {} : { enrichedAt: undefined }), updatedAt: stamp() }
        await db.books.put(automatic(next))
      })
    }
  }
}
