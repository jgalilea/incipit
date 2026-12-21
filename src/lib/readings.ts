/**
 * Reglas de estado y lecturas (decisiones.md, «Seguimiento»).
 *
 * - Leyendo abre una lectura con fecha de hoy. Si el libro ya estaba leído es
 *   una relectura; si estaba abandonado, se retoma la última.
 * - Leído y Abandonado cierran la lectura abierta con fecha de hoy.
 * - Pendiente descarta la lectura en curso; el historial se conserva.
 * - Solo puede haber una lectura abierta a la vez.
 * - Tras editar o eliminar lecturas a mano, el estado se deduce de ellas.
 *
 * Todo es puro: recibe las lecturas (no borradas) de un libro y devuelve la
 * lista nueva completa. El repositorio calcula qué cambió y lo guarda, y así
 * deshacer es tan simple como volver a la lista anterior.
 */
import { daysBetween } from './dates'
import type { IsoDate, Reading, ReadingResult, Status } from './model'

export interface ReadingsChange {
  status: Status
  readings: Reading[]
  /** Texto del aviso con «Deshacer». */
  message: string
}

type NewId = () => string

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Orden cronológico: por inicio o, si no se sabe, por fin. Las terminadas sin
 * ninguna fecha (relecturas importadas de Goodreads) van primero, y la abierta
 * sin fecha, al final.
 */
export function sortReadings(readings: Reading[]): Reading[] {
  const key = (r: Reading) => r.start ?? r.end ?? (r.result === 'ongoing' ? '9999-99-99' : '0000-00-00')
  return [...readings].sort((a, b) => key(a).localeCompare(key(b)))
}

/** La lectura en curso. Se reconoce por el resultado: una terminada puede no tener fecha de fin. */
export function openReading(readings: Reading[]): Reading | undefined {
  return readings.find((r) => r.result === 'ongoing')
}

export function lastReading(readings: Reading[]): Reading | undefined {
  return sortReadings(readings).at(-1)
}

function blank(bookId: string, id: string, start: IsoDate | null, end: IsoDate | null, result: ReadingResult): Reading {
  return { id, bookId, start, end, result, progress: [], updatedAt: 0, deleted: 0 }
}

/** Cambia el estado de un libro aplicando las reglas de las lecturas. Devuelve null si no cambia nada. */
export function changeStatus(
  bookId: string,
  current: Status,
  readings: Reading[],
  next: Status,
  today: IsoDate,
  newId: NewId,
): ReadingsChange | null {
  if (next === current) return null
  const list = sortReadings(readings).map((r) => ({ ...r }))
  const open = openReading(list)
  const last = list.at(-1)

  if (next === 'reading') {
    if (open) return { status: next, readings: list, message: 'Lectura en curso' }
    if (current === 'abandoned' && last) {
      last.end = null
      last.result = 'ongoing'
      return { status: next, readings: list, message: 'Retomas la lectura que habías dejado' }
    }
    const reread = list.some((r) => r.result === 'finished')
    list.push(blank(bookId, newId(), today, null, 'ongoing'))
    return { status: next, readings: list, message: reread ? 'Relectura empezada hoy' : 'Lectura empezada hoy' }
  }

  if (next === 'read' || next === 'abandoned') {
    const result: ReadingResult = next === 'read' ? 'finished' : 'abandoned'
    if (open) {
      open.end = today
      open.result = result
      if (next === 'read') {
        const days = open.start ? daysBetween(open.start, today) : null
        return {
          status: next,
          readings: list,
          message: days ? `Terminado hoy, en ${plural(days, 'día', 'días')}` : 'Terminado hoy',
        }
      }
      return { status: next, readings: list, message: 'Lectura abandonada hoy' }
    }
    if (last) {
      last.result = result
      return {
        status: next,
        readings: list,
        message: `La última lectura queda como ${result === 'finished' ? 'terminada' : 'abandonada'}`,
      }
    }
    list.push(blank(bookId, newId(), null, today, result))
    return {
      status: next,
      readings: list,
      message: 'Anotado con fecha de hoy. Toca la lectura si sabes cuándo empezaste',
    }
  }

  // Pendiente
  if (open) {
    return {
      status: next,
      readings: list.filter((r) => r !== open),
      message: 'Se descarta la lectura en curso',
    }
  }
  return { status: next, readings: list, message: 'Pendiente de nuevo. El historial se conserva' }
}

/** Tras editar o borrar lecturas a mano, el estado se deduce de ellas. */
export function deduceStatus(current: Status, readings: Reading[]): Status {
  if (openReading(readings)) return 'reading'
  const last = lastReading(readings)
  // Sin lecturas, el libro vuelve a Pendiente; si ya era Pendiente, se queda.
  if (!last || current === 'toRead') return 'toRead'
  return last.result === 'abandoned' ? 'abandoned' : 'read'
}

export type EditError = 'otherOpen' | 'endBeforeStart' | 'future'

export const EDIT_ERRORS: Record<EditError, string> = {
  otherOpen: 'Ya hay otra lectura en curso',
  endBeforeStart: 'El fin no puede ser anterior al inicio',
  future: 'La fecha no puede ser posterior a hoy',
}

/** Corrige las fechas de una lectura. Fin vacío = en curso (solo si no hay otra abierta). */
export function editReading(
  current: Status,
  readings: Reading[],
  id: string,
  patch: { start?: IsoDate | null; end?: IsoDate | null },
  today: IsoDate,
): ReadingsChange | { error: EditError } {
  const list = readings.map((r) => ({ ...r }))
  const r = list.find((x) => x.id === id)
  if (!r) return { error: 'otherOpen' }
  const start = patch.start !== undefined ? patch.start : r.start
  const end = patch.end !== undefined ? patch.end : r.end
  if ((start && start > today) || (end && end > today)) return { error: 'future' }
  if (start && end && end < start) return { error: 'endBeforeStart' }
  // Vaciar el fin reabre la lectura (como en el boceto): solo si no hay otra abierta.
  const reopens = patch.end === null && r.result !== 'ongoing'
  if (reopens && list.some((x) => x !== r && x.result === 'ongoing')) return { error: 'otherOpen' }
  r.start = start
  r.end = end
  if (reopens) r.result = 'ongoing'
  else if (end && r.result === 'ongoing') r.result = 'finished'
  const sorted = sortReadings(list)
  return { status: deduceStatus(current, sorted), readings: sorted, message: 'Fechas actualizadas' }
}

export function deleteReading(current: Status, readings: Reading[], id: string): ReadingsChange {
  const sorted = sortReadings(readings)
  const index = sorted.findIndex((r) => r.id === id)
  const list = sorted.filter((r) => r.id !== id).map((r) => ({ ...r }))
  return {
    status: deduceStatus(current, list),
    readings: list,
    message: `Lectura ${String(index + 1).padStart(2, '0')} eliminada`,
  }
}

/** Días de una lectura (hasta hoy si sigue abierta); null si no se sabe cuándo empezó. */
export function readingDays(r: Reading, today: IsoDate): number | null {
  return r.start ? daysBetween(r.start, r.end ?? today) : null
}
