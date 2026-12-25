/**
 * Cuándo se intentó completar cada libro y no se pudo del todo: la cola no lo vuelve a intentar antes
 * de un día. Se guarda en este dispositivo (`meta`), sin sincronizar.
 */
import { db } from '../db/db'
import type { Book } from '../lib/model'

/** Cada cuánto se vuelve a intentar un libro que no se pudo completar. */
export const RETRY_AFTER = 24 * 3600_000
const TRIED_KEY = 'enrichTried'

/** Cuándo se intentó cada libro (con su obra y edición: si cambian, es otro intento). */
export type Tried = Record<string, number>
export const triedKey = (b: Book) => `${b.id}|${b.workId ?? ''}|${b.editionId ?? ''}|${b.isbn ?? ''}`
export const loadTried = async (): Promise<Tried> => ((await db.meta.get(TRIED_KEY))?.value as Tried | undefined) ?? {}

/** Añade estos intentos a los guardados (y olvida los viejos). */
export async function saveTried(add: Tried): Promise<void> {
  const keep = Date.now() - 2 * RETRY_AFTER
  await db.transaction('rw', db.meta, async () => {
    const all = { ...(await loadTried()), ...add }
    await db.meta.put({ key: TRIED_KEY, value: Object.fromEntries(Object.entries(all).filter(([, t]) => t > keep)) })
  })
}
