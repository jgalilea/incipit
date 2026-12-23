/**
 * Motor de sincronización (docs/v2/sincronizacion.md §4).
 *
 * - Sube los registros pendientes (`dirty = 1`) en lotes, aplica lo que vuelve
 *   fundiéndolo campo a campo con lo local y guarda el cursor del servidor.
 *   Repite mientras quede algo por bajar o por subir.
 * - Un registro deja de estar pendiente solo si no cambió mientras viajaba.
 * - Lo que llega se limpia como una copia importada (src/backup/sanitize.ts).
 * - Va en segundo plano: la interfaz nunca lo espera. Sin vincular, no hace
 *   ninguna petición.
 */
import type { Table } from 'dexie'
import { db } from '../db/db'
import { sanitizeBook, sanitizeReading, sanitizeSettings } from '../backup/sanitize'
import { today } from '../lib/dates'
import { DEFAULT_SETTINGS, type Reading, type Settings } from '../lib/model'
import { api, SyncApiError } from './api'
import { FROM_SYNC, setLocalChangeListener } from './clocks'
import { clocksOf, mergeRecords, sameRecord, type Clocks, type SyncRecord } from './merge'
import { normalizeBooks } from './normalize'
import { LIMITS, type RecordKind, type WireRecord } from './protocol'
import { getSyncStatus, loadSyncState, resetSyncState, saveSyncState, setSyncStatus, type SyncProgress } from './state'

/** Un registro sincronizable tal como está en IndexedDB (con su marca de pendiente). */
type Row = SyncRecord & { dirty?: 0 | 1 }

const TABLES: Record<RecordKind, () => Table<Row, string>> = {
  settings: () => db.settings as unknown as Table<Row, string>,
  book: () => db.books as unknown as Table<Row, string>,
  reading: () => db.readings as unknown as Table<Row, string>,
}
const KINDS: RecordKind[] = ['settings', 'book', 'reading']

/** Bytes por subida: el Worker tiene 10 ms de CPU por petición. */
const PUSH_BYTES = 200_000
/** Vueltas como mucho en una sincronización (500 registros por bajada: 50.000 registros). */
const MAX_ROUNDS = 100
/** Esperas tras un fallo (red o servidor), cada vez más largas. */
const BACKOFF = [15_000, 30_000, 60_000, 120_000, 300_000]
/** Con la app a la vista, cada 5 minutos. */
const INTERVAL = 5 * 60_000
/** Tras un cambio local, 2 s (así varios cambios seguidos viajan juntos). */
const AFTER_CHANGE = 2_000

function stripLocal(rec: Row): SyncRecord {
  const { dirty: _dirty, ...rest } = rec
  return { ...rest, clocks: clocksOf(rest) }
}

function cleanClocks(v: unknown): Clocks {
  const out: Clocks = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const [k, t] of Object.entries(v).slice(0, 200)) if (typeof t === 'number' && Number.isFinite(t) && t >= 0 && k !== '__proto__') out[k] = t
  return out
}

/** Un registro que llega del servidor, limpio; null si no vale. */
export function sanitizeIncoming(w: WireRecord): Row | null {
  if (!w || typeof w !== 'object' || !w.data || typeof w.data !== 'object') return null
  const data = w.data as unknown as Record<string, unknown>
  let clean: Row | null = null
  if (w.kind === 'book') clean = sanitizeBook(data, today()) as unknown as Row | null
  else if (w.kind === 'reading') clean = sanitizeReading(data) as unknown as Row | null
  else if (w.kind === 'settings' && data.id === DEFAULT_SETTINGS.id) clean = sanitizeSettings(data, DEFAULT_SETTINGS) as unknown as Row | null
  if (!clean || clean.id !== w.id || clean.id !== data.id) return null
  if (w.kind === 'settings') (clean as unknown as Settings).deleted = 0
  clean.clocks = cleanClocks(data.clocks)
  return clean
}

/** Los pendientes de subir, hasta el tope de registros y de bytes. */
async function collectDirty(maxRecords: number, maxBytes: number, skip: Set<string>): Promise<WireRecord[]> {
  const out: WireRecord[] = []
  let bytes = 0
  for (const kind of KINDS) {
    const rows = await TABLES[kind]().where('dirty').equals(1).limit(maxRecords + skip.size).toArray()
    for (const row of rows) {
      if (out.length >= maxRecords) return out
      if (skip.has(`${kind}:${row.id}`)) continue
      const data = stripLocal(row)
      const size = JSON.stringify(data).length
      if (out.length && bytes + size > maxBytes) return out
      bytes += size
      out.push({ kind, id: row.id, data })
    }
  }
  return out
}

async function countDirty(): Promise<number> {
  const counts = await Promise.all(KINDS.map((k) => TABLES[k]().where('dirty').equals(1).count()))
  return counts.reduce((a, b) => a + b, 0)
}

/** Aplica la respuesta: quita la marca a lo subido que no cambió y funde lo que llega. Devuelve los libros afectados. */
async function applyResponse(sent: WireRecord[], changes: WireRecord[]): Promise<Set<string>> {
  const affected = new Set<string>()
  await db.transaction('rw', db.books, db.readings, db.settings, async () => {
    for (const s of sent) {
      const table = TABLES[s.kind]()
      const cur = await table.get(s.id)
      if (cur?.dirty && cur.updatedAt === s.data.updatedAt) await table.put({ ...cur, dirty: 0, [FROM_SYNC]: true })
    }
    for (const c of changes) {
      const clean = sanitizeIncoming(c)
      if (!clean) continue
      const table = TABLES[c.kind]()
      const cur = await table.get(clean.id)
      const merged = cur ? mergeRecords(stripLocal(cur), clean) : clean
      // Si lo de aquí tenía algo más nuevo, sigue pendiente: hay que subirlo.
      const dirty = sameRecord(merged, clean) ? 0 : 1
      await table.put({ ...merged, dirty, [FROM_SYNC]: true })
      if (c.kind === 'book') affected.add(clean.id)
      else if (c.kind === 'reading') affected.add((clean as unknown as Reading).bookId)
    }
  })
  return affected
}

/* ------------------------------------------------------------- bucle */

/** La sincronización en marcha y la generación en la que empezó. */
let running: { epoch: number; promise: Promise<void> } | null = null
let queued: Promise<void> | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let failures = 0
/**
 * Generación: sube al vincular y al desvincular. Una sincronización que empezó
 * en otra generación (por ejemplo, la que estaba en marcha al desvincular) ya
 * no escribe nada: ni el cursor de la cuenta anterior ni «desvinculado».
 */
let epoch = 0

/**
 * Sincroniza ya. Si ya hay una en marcha, se encadena otra que empieza al
 * terminar aquella, y la promesa es la de esa segunda: quien la pide (activar,
 * vincular) espera a una sincronización que ve sus cambios, no a una anterior.
 */
export function syncNow(): Promise<void> {
  clearTimeout(timer)
  // Una de otra generación (la de antes de desvincular o vincular) no se espera: se descarta sola.
  if (!running || running.epoch !== epoch) return start()
  queued ??= running.promise.then(() => {
    queued = null
    return syncNow()
  })
  return queued
}

function start(): Promise<void> {
  const entry = { epoch, promise: Promise.resolve() }
  entry.promise = run().finally(() => {
    if (running === entry) running = null
  })
  running = entry
  return entry.promise
}

/** Sincroniza dentro de `delay` ms (si no hay otra antes). */
export function scheduleSync(delay = AFTER_CHANGE): void {
  clearTimeout(timer)
  timer = setTimeout(() => void syncNow(), delay)
}

async function run(): Promise<void> {
  const mine = epoch
  const stale = () => mine !== epoch
  let state = await loadSyncState()
  if (!state.linked) {
    if (!stale()) setSyncStatus({ phase: state.lost ? 'lost' : 'off' })
    return
  }
  const lastSync = state.lastSync
  // Progreso para la interfaz: cuántos cambios hay que subir y cuántos se han subido y recibido.
  const total = await countDirty()
  let sentCount = 0
  let received = 0
  const progress = (): SyncProgress => ({ sent: Math.min(sentCount, total), total, received })
  setSyncStatus({ phase: 'syncing', lastSync, progress: progress() })
  let maxRecords: number = LIMITS.pushBatch
  let maxBytes = PUSH_BYTES
  const skip = new Set<string>()
  try {
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const sent = await collectDirty(maxRecords, maxBytes, skip)
      let res
      try {
        res = await api.sync({ cursor: state.cursor, changes: sent })
      } catch (e) {
        // Un lote que el servidor no acepta por tamaño: se parte. Un registro solo que no cabe, se aparta.
        if (e instanceof SyncApiError && e.code === 'tooLarge') {
          if (sent.length <= 1) {
            if (sent[0]) skip.add(`${sent[0].kind}:${sent[0].id}`)
          } else {
            maxRecords = Math.max(1, Math.floor(sent.length / 2))
            maxBytes = Math.max(10_000, Math.floor(maxBytes / 2))
          }
          continue
        }
        throw e
      }
      if (stale()) return
      const affected = await applyResponse(sent, res.changes)
      state = await saveSyncState({ cursor: res.cursor })
      if (affected.size) await normalizeBooks(affected)
      sentCount += sent.length
      received += res.changes.length
      if (stale()) return
      setSyncStatus({ phase: 'syncing', lastSync, progress: progress() })
      if (!res.more && (await countDirty()) - skip.size <= 0) break
    }
    if (stale()) return
    failures = 0
    state = await saveSyncState({ lastSync: Date.now() })
    setSyncStatus(skip.size ? { phase: 'error', error: 'tooLarge', lastSync: state.lastSync } : { phase: 'idle', lastSync: state.lastSync })
  } catch (e) {
    if (!stale()) await handleError(e, lastSync)
  }
}

async function handleError(e: unknown, lastSync?: number): Promise<void> {
  const code = e instanceof SyncApiError ? e.code : 'server'
  if (code === 'unauthorized') {
    // La sesión ya no existe: se desvinculó desde otro dispositivo o se borraron los datos.
    // La clave se olvida también (si el dispositivo se perdió, que no sirva para volver a entrar).
    epoch++
    await resetSyncState({ lost: true })
    setSyncStatus({ phase: 'lost' })
    return
  }
  const offline = code === 'network' || (typeof navigator !== 'undefined' && navigator.onLine === false)
  setSyncStatus({ phase: offline ? 'offline' : 'error', error: code, lastSync })
  if (code === 'quota') return
  const wait = BACKOFF[Math.min(failures, BACKOFF.length - 1)]!
  failures++
  scheduleSync(wait)
}

/* ------------------------------------------------------ vincular y desvincular */

/** Marca todo como pendiente de subir (al vincular: las dos bibliotecas se juntan). */
export async function markAllDirty(): Promise<void> {
  await db.transaction('rw', db.books, db.readings, db.settings, async () => {
    for (const kind of KINDS)
      await TABLES[kind]()
        .toCollection()
        .modify((r) => {
          r.clocks = clocksOf(r)
          r.dirty = 1
          r[FROM_SYNC] = true
        })
  })
}

/** Tras entrar (cuenta nueva, clave, código o passkey): todo pendiente, cursor a cero y a sincronizar. */
export async function startLinked(patch: { key?: string; keyId?: string } = {}): Promise<void> {
  epoch++
  clearTimeout(timer)
  await resetSyncState({ linked: true, cursor: 0, linkedAt: Date.now(), ...patch })
  await markAllDirty()
  failures = 0
  await syncNow()
}

/** Deja de sincronizar en este dispositivo. Con `erase`, también borra sus libros y lecturas. */
export async function stopLinked(erase = false): Promise<void> {
  epoch++
  clearTimeout(timer)
  await resetSyncState()
  if (erase) await db.transaction('rw', db.books, db.readings, async () => Promise.all([db.books.clear(), db.readings.clear()]))
  setSyncStatus({ phase: 'off' })
}

/* ------------------------------------------------------------- arranque */

let started = false

/** Cookie compañera de la sesión (sin HttpOnly): hay sesión aunque iOS haya borrado los datos de la web. */
export function hasLinkedCookie(): boolean {
  return typeof document !== 'undefined' && /(?:^|;\s*)incipit_linked=1(?:;|$)/.test(document.cookie)
}

/**
 * Arranca la sincronización en segundo plano: al abrir, tras cada cambio local,
 * al volver a la app, al recuperar la conexión y cada 5 minutos a la vista.
 */
export async function initSync(): Promise<void> {
  if (started) return
  started = true
  const state = await loadSyncState()
  if (!state.linked && hasLinkedCookie()) {
    // La sesión sigue pero los datos locales no (iOS borra las webs que no se usan): se baja todo.
    await startLinked()
  } else if (state.linked) {
    void syncNow()
  } else {
    setSyncStatus({ phase: state.lost ? 'lost' : 'off' })
  }
  setLocalChangeListener(() => {
    if (getSyncStatus().phase !== 'off' && getSyncStatus().phase !== 'lost') scheduleSync()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncIfLinked()
  })
  addEventListener('online', () => void syncIfLinked())
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncIfLinked()
  }, INTERVAL)
}

async function syncIfLinked(): Promise<void> {
  if ((await loadSyncState()).linked) await syncNow()
}
