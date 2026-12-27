/**
 * Recordatorio de copia de seguridad (fase 5): cuándo toca y las fechas que lo deciden.
 *
 * Las fechas viven en `meta`: son de cada dispositivo, no se sincronizan y «Borrar los datos de este
 * dispositivo» las borra con todo lo demás.
 *  - `lastExport`: la última copia en JSON.
 *  - `backupSince`: cuándo vio la app por primera vez libros en este dispositivo. No vale el `addedAt` de
 *    los libros: los importados de Goodreads traen el suyo, de hace años, y el aviso saldría al día
 *    siguiente de importar. Quien ya usaba la app empieza a contar al abrir esta versión.
 *  - `reminderSnoozed`: cuándo se pulsó «Ahora no».
 */
import { db } from '../db/db'
import { clocksOf, type SyncRecord } from '../sync/merge'

export const REMINDER_MIN_BOOKS = 10
export const REMINDER_DAYS = 30
const WAIT = REMINDER_DAYS * 86_400_000

const LAST_EXPORT = 'lastExport'
const SINCE = 'backupSince'
const SNOOZED = 'reminderSnoozed'

export interface ReminderDates {
  lastExport?: number
  since?: number
  snoozed?: number
  /** Ha cambiado algo desde la última copia. */
  changed: boolean
}

export interface ReminderInput extends ReminderDates {
  /** Este dispositivo sincroniza; `undefined` mientras no se sabe. */
  linked: boolean | undefined
  /** Libros en la biblioteca. */
  books: number
  now: number
}

/** ¿Toca enseñar el aviso? */
export function showReminder({ linked, books, now, lastExport, since, snoozed, changed }: ReminderInput): boolean {
  if (linked !== false || books < REMINDER_MIN_BOOKS) return false
  if (snoozed !== undefined && now - snoozed < WAIT) return false
  const from = lastExport ?? since
  if (from === undefined || now - from < WAIT) return false
  // Sin ninguna copia todo está sin guardar; con ella, tiene que haber algo nuevo.
  return lastExport === undefined || changed
}

async function read(key: string): Promise<number | undefined> {
  const value = (await db.meta.get(key))?.value
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

export const lastExport = () => read(LAST_EXPORT)

export async function recordExport(at = Date.now()): Promise<void> {
  await db.meta.put({ key: LAST_EXPORT, value: at })
}

/**
 * Al restaurar una copia en un dispositivo sin libros, todo lo que hay está en ella: cuenta como la última
 * copia, con la fecha en que se hizo (si es de hace meses, es lo que hay).
 */
export async function recordRestore(exportedAt: string, now = Date.now()): Promise<void> {
  const at = Date.parse(exportedAt)
  if (!Number.isFinite(at)) return
  await db.transaction('rw', db.meta, async () => {
    const value = Math.min(at, now)
    if (value > ((await read(LAST_EXPORT)) ?? 0)) await recordExport(value)
  })
}

export async function snoozeReminder(now = Date.now()): Promise<void> {
  await db.meta.put({ key: SNOOZED, value: now })
}

/**
 * Apunta desde cuándo hay libros aquí y corrige las fechas que han quedado en el futuro (el reloj del
 * dispositivo se atrasó): si no, el aviso no volvería a salir hasta alcanzarlas.
 */
export async function prepareReminder(hasBooks: boolean, now = Date.now()): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    for (const key of [LAST_EXPORT, SINCE, SNOOZED]) {
      const value = await read(key)
      if (value !== undefined && value > now) await db.meta.put({ key, value: now })
    }
    if (hasBooks && (await read(SINCE)) === undefined) await db.meta.put({ key: SINCE, value: now })
  })
}

/**
 * ¿Ha cambiado algo de los libros o las lecturas (borrados incluidos) después de `at`? Se miran los
 * relojes por campo: lo que escribe una tarea automática (completar, emparejar) lleva un reloj débil, que
 * no es una hora, y así no cuenta aunque mueva `updatedAt`.
 */
export async function changedSince(at: number): Promise<boolean> {
  const touched = (r: unknown) => Object.values(clocksOf(r as SyncRecord)).some((clock) => clock > at)
  return (
    !!(await db.books.where('updatedAt').above(at).filter(touched).first()) ||
    !!(await db.readings.where('updatedAt').above(at).filter(touched).first())
  )
}

export async function loadReminder(): Promise<ReminderDates> {
  const [copy, since, snoozed] = [await read(LAST_EXPORT), await read(SINCE), await read(SNOOZED)]
  return { lastExport: copy, since, snoozed, changed: copy === undefined || (await changedSince(copy)) }
}
