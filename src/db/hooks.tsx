/**
 * Datos de la biblioteca siempre cargados y en vivo.
 *
 * Una sola consulta viva para libros, lecturas y ajustes, en la raíz de la
 * app: así ninguna pantalla espera a IndexedDB al abrirse (antes cada una
 * pedía sus datos y pasaba por un instante en blanco). Cuando cambia algo en
 * la base de datos, todo se repinta solo.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { db } from './db'
import { DEFAULT_SETTINGS, SETTINGS_ID, type Book, type Reading, type Settings } from '../lib/model'

interface LibraryData {
  books: Book[]
  byId: Map<string, Book>
  readings: Map<string, Reading[]>
  settings: Settings
}

const LibraryContext = createContext<LibraryData | undefined>(undefined)

export function LibraryProvider({ children }: { children: ReactNode }) {
  const books = useLiveQuery(() => db.books.where('deleted').equals(0).toArray(), [])
  const readings = useLiveQuery(() => db.readings.where('deleted').equals(0).toArray(), [])
  const settings = useLiveQuery(() => db.settings.get(SETTINGS_ID), [])

  const value = useMemo<LibraryData | undefined>(() => {
    if (!books || !readings) return undefined
    const map = new Map<string, Reading[]>()
    for (const r of readings) {
      const list = map.get(r.bookId)
      if (list) list.push(r)
      else map.set(r.bookId, [r])
    }
    return { books, byId: new Map(books.map((b) => [b.id, b])), readings: map, settings: { ...DEFAULT_SETTINGS, ...settings } }
  }, [books, readings, settings])

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>
}

const useData = () => useContext(LibraryContext)

export function useSettings(): Settings {
  return useData()?.settings ?? DEFAULT_SETTINGS
}

/** Todos los libros vivos; undefined solo mientras se abre la base de datos al arrancar. */
export function useBooks(): Book[] | undefined {
  return useData()?.books
}

export function useBook(id: string): Book | null | undefined {
  const data = useData()
  return data ? (data.byId.get(id) ?? null) : undefined
}

const NONE: Reading[] = []

export function useReadings(bookId: string): Reading[] | undefined {
  const data = useData()
  return data ? (data.readings.get(bookId) ?? NONE) : undefined
}

/** Todas las lecturas vivas, agrupadas por libro. */
export function useReadingsByBook(): Map<string, Reading[]> | undefined {
  return useData()?.readings
}
