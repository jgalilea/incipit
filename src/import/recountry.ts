/**
 * «También los que tengo» (fase 4): tras cambiar el país, vuelve a elegir la edición de los libros
 * de la biblioteca, poco a poco y en segundo plano.
 *
 * - No toca los de edición fijada, los leídos en su idioma original ni los que no tienen obra; y en
 *   los demás, nada de lo escrito a mano. La saga y los géneros se quedan.
 * - Es reanudable: lo pendiente se guarda en este dispositivo (`meta`) y se sigue al abrir la app.
 * - Manda el último país elegido: si cambia a medias, se vuelve a empezar con todos.
 * - No pregunta nada a Wikidata (no se vuelven a completar); a la BNE, solo por ISBN de España y al
 *   final, por la edición con la que se queda cada libro (después de unificar las sagas).
 */
import { bneByIsbn, bneTitleFits } from '../catalog/bne'
import { editionFields, switchEdition } from '../catalog/apply'
import { checkCover } from '../catalog/covers'
import { pickMainEdition, toEdition } from '../catalog/edition'
import { isSpanishIsbn } from '../catalog/language'
import { CatalogError, getEditions } from '../catalog/openLibrary'
import { normalize, splitTitle } from '../catalog/text'
import { db } from '../db/db'
import { loadSettings } from '../db/settings'
import { stamp } from '../db/stamp'
import type { CountryId } from '../lib/countries'
import { withoutManual } from '../lib/manual'
import type { Book } from '../lib/model'
import { automatic } from '../sync/clocks'
import { unifySeries } from './queue'

export const COUNTRY_JOB = 'countryJob'

export interface CountryJob {
  country: CountryId
  /** Libros que faltan, por su id. */
  pending: string[]
  /** Sagas de los que han cambiado: después se unifican. */
  series: string[]
  /** Libros por cuya edición final falta preguntar a la BNE. */
  check?: string[]
  failures?: Record<string, number>
}

const MAX_FAILURES = 3

/** ¿Se le puede volver a elegir la edición? */
export const canRechoose = (b: Book): boolean =>
  !b.deleted && !!b.workId && !b.editionPinned && b.language === 'es' && b.match?.state !== 'pending'

const applicable = async () => (await db.books.where('deleted').equals(0).toArray()).filter(canRechoose)

export const countRechoosable = async (): Promise<number> => (await applicable()).length

export const loadCountryJob = async (): Promise<CountryJob | null> => ((await db.meta.get(COUNTRY_JOB))?.value as CountryJob) ?? null

const saveJob = (job: CountryJob) => db.meta.put({ key: COUNTRY_JOB, value: job })

async function newJob(country: CountryId, check: string[] = []): Promise<CountryJob> {
  const job = { country, pending: (await applicable()).map((b) => b.id), series: [], check }
  await saveJob(job)
  return job
}

/** El usuario ha dicho «También los que tengo». */
export async function startCountryJob(): Promise<void> {
  await newJob((await loadSettings()).country)
  return resumeCountryJob()
}

let running: Promise<void> | null = null

/** Sigue con lo pendiente, si hay algo. */
export function resumeCountryJob(): Promise<void> {
  running ??= run().finally(() => {
    running = null
  })
  return running
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false

const union = (a: string[] = [], b: string[] = []) => [...new Set([...a, ...b])]

/** Sin conexión, o cortada porque la app se cierra o se recarga: para luego, sin contar como intento. */
const later = (e: unknown) => e instanceof CatalogError && (e.kind === 'offline' || e.kind === 'aborted')

async function run(): Promise<void> {
  for (;;) {
    let job = await loadCountryJob()
    if (!job || !online()) return
    const { country } = await loadSettings()
    // Otro país desde que se empezó: otra vez todos, para que no quede una mezcla.
    if (country !== job.country) job = await newJob(country, job.check)
    // Primero todas las ediciones, después las sagas y al final la BNE.
    const rechoosing = job.pending.length > 0
    if (!rechoosing && job.series.length) {
      const keys = new Set(job.series)
      // Los tomos se apuntan antes de unificar: si se corta a medias, la BNE no se salta ninguno.
      const volumes = (await applicable()).filter((b) => b.series && keys.has(normalize(b.series))).map((b) => b.id)
      await saveJob({ ...job, check: union(job.check, volumes) })
      await unifySeries(keys, { onlySpanish: true, keepCompleted: true })
      await saveJob({ ...(await loadCountryJob())!, series: [] })
      continue
    }
    const id = rechoosing ? job.pending[0]! : job.check?.[0]
    if (!id) {
      // Si cambió el país mientras tanto, la vuelta siguiente lo recoge.
      if ((await loadSettings()).country !== job.country) continue
      await db.meta.delete(COUNTRY_JOB)
      return
    }
    let failed = false
    try {
      if (rechoosing) await rechoose(id, job.country)
      else await askBne(id)
    } catch (e) {
      if (later(e)) return
      failed = true
    }
    // Se relee: `rechoose` apunta lo suyo en la misma transacción que el libro.
    job = (await loadCountryJob())!
    const key = rechoosing ? id : `bne:${id}`
    const failures = (job.failures?.[key] ?? 0) + (failed ? 1 : 0)
    const list = rechoosing ? job.pending : (job.check ?? [])
    // Uno que falla vuelve al final, hasta tres veces.
    const rest = list.filter((x) => x !== id)
    await saveJob({
      ...job,
      [rechoosing ? 'pending' : 'check']: failed && failures < MAX_FAILURES ? [...rest, id] : rest,
      failures: failed ? { ...job.failures, [key]: failures } : job.failures,
    })
  }
}

/** La edición de un libro para el país. */
async function rechoose(id: string, country: CountryId): Promise<void> {
  const book = await db.books.get(id)
  if (!book || !canRechoose(book)) return
  const editions = await getEditions(book.workId!, { persist: true, background: true })
  const main = await pickMainEdition(editions, 'spa', checkCover, country)
  if (!main) return
  const edition = toEdition(main.edition, book.workId!)
  if (edition.id === book.editionId) return
  await db.editions.put(edition)
  await db.transaction('rw', db.books, db.settings, db.meta, async () => {
    const current = await db.books.get(id)
    // Se relee: pueden haber cambiado el libro o el país mientras se preguntaba.
    if (!current || !canRechoose(current) || current.workId !== book.workId || current.editionId !== book.editionId) return
    if ((await loadSettings()).country !== country) return
    const next = { ...current, ...withoutManual(current, switchEdition(current, editionFields(main, book.workId!))), updatedAt: stamp() }
    await db.books.put(automatic(next))
    const job = (await loadCountryJob())!
    await saveJob({
      ...job,
      check: union(job.check, [id]),
      series: next.series ? union(job.series, [normalize(next.series)]) : job.series,
    })
  })
}

/** El título y las páginas de la BNE para la edición con la que se ha quedado. Lanza si la BNE falla. */
async function askBne(id: string): Promise<void> {
  const book = await db.books.get(id)
  if (!book || !canRechoose(book) || !book.isbn || !isSpanishIsbn(book.isbn)) return
  const bne = await bneByIsbn(book.isbn, { background: true })
  if (!bne) return
  const work = await db.works.get(book.workId!)
  await db.transaction('rw', db.books, async () => {
    const current = await db.books.get(id)
    if (!current || !canRechoose(current) || current.editionId !== book.editionId || current.isbn !== book.isbn) return
    const fields: Partial<Book> = {}
    if (bneTitleFits(bne.title, [current.title, work?.title ?? ''])) fields.title = splitTitle(bne.title).title || bne.title
    if (bne.pages) fields.pages = bne.pages
    await db.books.put(automatic({ ...current, ...withoutManual(current, fields), updatedAt: stamp() }))
  })
}
