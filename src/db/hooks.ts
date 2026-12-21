/** Lecturas en vivo de IndexedDB: la interfaz se repinta sola cuando cambian los datos. */
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from './db'
import { DEFAULT_SETTINGS, SETTINGS_ID, type Book, type Reading, type Settings } from '../lib/model'

export function useSettings(): Settings {
  return useLiveQuery(() => db.settings.get(SETTINGS_ID), []) ?? DEFAULT_SETTINGS
}

/** Todos los libros vivos; undefined mientras carga. */
export function useBooks(): Book[] | undefined {
  return useLiveQuery(() => db.books.where('deleted').equals(0).toArray(), [])
}

export function useBook(id: string): Book | null | undefined {
  return useLiveQuery(async () => {
    const b = await db.books.get(id)
    return b && !b.deleted ? b : null
  }, [id])
}

export function useReadings(bookId: string): Reading[] | undefined {
  return useLiveQuery(
    async () => (await db.readings.where('bookId').equals(bookId).toArray()).filter((r) => !r.deleted),
    [bookId],
  )
}

/** Todas las lecturas vivas, agrupadas por libro. */
export function useReadingsByBook(): Map<string, Reading[]> | undefined {
  return useLiveQuery(async () => {
    const map = new Map<string, Reading[]>()
    for (const r of await db.readings.where('deleted').equals(0).toArray()) {
      const list = map.get(r.bookId)
      if (list) list.push(r)
      else map.set(r.bookId, [r])
    }
    return map
  }, [])
}
