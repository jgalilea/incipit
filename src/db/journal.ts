/**
 * Apuntes de lo que quedaba por guardar al cerrarse la app. IndexedDB es
 * asíncrono y al recargar o cerrar la pestaña la escritura puede quedarse a
 * medias; localStorage es síncrono y aguanta. Al volver a abrir la app se
 * aplican y se borran.
 */
import { setProgress, updateBook } from './repo'

const PREFIX = 'incipit.pending.'

type Entry = { kind: 'notes'; bookId: string; value: string } | { kind: 'progress'; bookId: string; value: number; date: string }

export function writePending(entry: Entry): void {
  try {
    localStorage.setItem(`${PREFIX}${entry.kind}.${entry.bookId}`, JSON.stringify(entry))
  } catch {
    // Sin localStorage (modo privado lleno…): se queda con el guardado normal.
  }
}

export function clearPending(kind: Entry['kind'], bookId: string): void {
  try {
    localStorage.removeItem(`${PREFIX}${kind}.${bookId}`)
  } catch {
    /* nada */
  }
}

/** Aplica lo pendiente de la vez anterior (al arrancar). */
export async function applyPending(): Promise<number> {
  let n = 0
  let keys: string[] = []
  try {
    keys = Object.keys(localStorage).filter((k) => k.startsWith(PREFIX))
  } catch {
    return 0
  }
  for (const k of keys) {
    try {
      const e = JSON.parse(localStorage.getItem(k) ?? 'null') as Entry | null
      if (e?.kind === 'notes' && typeof e.value === 'string') await updateBook(e.bookId, { notes: e.value })
      else if (e?.kind === 'progress' && typeof e.value === 'number') await setProgress(e.bookId, e.value, e.date)
      n++
    } catch {
      // El libro ya no existe o el apunte está dañado: se descarta.
    }
    localStorage.removeItem(k)
  }
  return n
}
