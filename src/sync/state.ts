/**
 * Estado local de la sincronización (tabla `meta`, que no se sincroniza) y
 * estado en vivo para la interfaz.
 */
import { db } from '../db/db'

export interface SyncState {
  /** Este dispositivo está vinculado (tiene sesión en el servidor). */
  linked: boolean
  /** Cursor del servidor: hasta dónde se ha bajado. */
  cursor: number
  /** La clave, si este dispositivo la conoce (la creó o entró con ella). */
  key?: string
  /** Huella de esa clave, para saber si otro dispositivo creó una nueva. */
  keyId?: string
  /** Cuándo se vinculó. */
  linkedAt?: number
  /** Última sincronización correcta. */
  lastSync?: number
  /** Se perdió la vinculación desde fuera (desvinculado en otro dispositivo o datos borrados). */
  lost?: boolean
}

const KEY = 'sync'
const EMPTY: SyncState = { linked: false, cursor: 0 }

export async function loadSyncState(): Promise<SyncState> {
  const row = await db.meta.get(KEY)
  return { ...EMPTY, ...(row?.value as Partial<SyncState> | undefined) }
}

/** Guarda un cambio del estado. Con `guard`, solo si sigue valiendo dentro de la transacción (si no, null). */
export async function saveSyncState(patch: Partial<SyncState>): Promise<SyncState>
export async function saveSyncState(patch: Partial<SyncState>, guard: () => boolean): Promise<SyncState | null>
export async function saveSyncState(patch: Partial<SyncState>, guard?: () => boolean): Promise<SyncState | null> {
  return db.transaction('rw', db.meta, async () => {
    if (guard && !guard()) return null
    const next = { ...(await loadSyncState()), ...patch }
    for (const k of Object.keys(next) as (keyof SyncState)[]) if (next[k] === undefined) delete next[k]
    await db.meta.put({ key: KEY, value: next })
    return next
  })
}

export async function resetSyncState(patch: Partial<SyncState> = {}): Promise<SyncState> {
  await db.meta.put({ key: KEY, value: { ...EMPTY, ...patch } })
  return { ...EMPTY, ...patch }
}

/** Los límites diarios del plan gratuito se reinician a las 00:00 UTC: cuándo es eso, en ms. */
export function nextLimitReset(now = Date.now()): number {
  const d = new Date(now)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
}

/** La hora local en que se reinician («01:00» en España en invierno). */
export function limitResetTime(now = Date.now()): string {
  return new Date(nextLimitReset(now)).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
}

/* ------------------------------------------------------- estado en vivo */

export type SyncPhase = 'off' | 'idle' | 'syncing' | 'offline' | 'error' | 'lost'

/** Progreso de la sincronización en marcha (para que se vea qué está haciendo). */
export interface SyncProgress {
  /** Cambios de este dispositivo subidos en esta sincronización… */
  sent: number
  /** …de los que había pendientes al empezar. */
  total: number
  /** Registros recibidos del servidor. */
  received: number
}

export interface SyncStatus {
  phase: SyncPhase
  lastSync?: number
  /** Código del último error (`network`, `server`, `quota`…). */
  error?: string
  progress?: SyncProgress
  /** Con `tooLarge`: cuántos registros se han quedado sin subir (lo demás, sí). */
  skipped?: number
}

let status: SyncStatus = { phase: 'off' }
const listeners = new Set<() => void>()

export function getSyncStatus(): SyncStatus {
  return status
}

export function setSyncStatus(next: SyncStatus): void {
  const same = (a?: SyncProgress, b?: SyncProgress) => a?.sent === b?.sent && a?.total === b?.total && a?.received === b?.received
  if (next.phase === status.phase && next.lastSync === status.lastSync && next.error === status.error && next.skipped === status.skipped && same(next.progress, status.progress)) return
  status = next
  for (const fn of listeners) fn()
}

/**
 * Aviso de que llegaron registros de otro dispositivo (la app completa después
 * los libros que lleguen sin completar). Aquí y no en el motor, para que quien
 * escucha no tenga que cargarlo.
 */
let receivedListener: (() => void) | null = null
export function setReceivedListener(fn: (() => void) | null): void {
  receivedListener = fn
}
export function notifyReceived(): void {
  receivedListener?.()
}

export function subscribeSyncStatus(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
