/**
 * Motor de sincronización (docs/v2/sincronizacion.md §4).
 *
 * - Sube los registros pendientes (`dirty = 1`) en lotes (cada libro, con sus
 *   lecturas), aplica lo que vuelve fundiéndolo campo a campo con lo local y guarda el cursor del servidor.
 *   Repite mientras quede algo por bajar o por subir.
 * - Un registro deja de estar pendiente solo si no cambió mientras viajaba.
 * - Los libros recibidos se revisan (normalize.ts) al acabar la bajada, nunca con una página a medias.
 * - Sin espacio (en la cuenta o en el servidor) deja de subir, pero sigue bajando.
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
import { syncLog } from './log'
import {
  getSyncStatus,
  loadSyncState,
  nextLimitReset,
  notifyReceived,
  resetSyncState,
  saveSyncState,
  setSyncStatus,
  type SyncProgress,
  type SyncState,
} from './state'

/** Un registro sincronizable tal como está en IndexedDB (con su marca de pendiente). */
type Row = SyncRecord & { dirty?: 0 | 1 }

const TABLES: Record<RecordKind, () => Table<Row, string>> = {
  settings: () => db.settings as unknown as Table<Row, string>,
  book: () => db.books as unknown as Table<Row, string>,
  reading: () => db.readings as unknown as Table<Row, string>,
}
const KINDS: RecordKind[] = ['settings', 'book', 'reading']

/**
 * Bytes por subida. El Worker tiene 10 ms de CPU por petición en el plan
 * gratuito: medido con la biblioteca real (23-12-2026), fundir 200 libros que
 * cambiaron en los dos lados costaba ~15 ms. Con 64 KB (unos 45 libros) el peor
 * caso se queda en ~3,5 ms; el servidor admite hasta `LIMITS.requestBytes` (96 KB,
 * ~5 ms en el peor caso, worker/cpu.test.ts) y lo que pase recibe `tooLarge`.
 */
const PUSH_BYTES = 64_000
/** Si el servidor falla con un lote (por ejemplo, por pasarse de CPU), se parte hasta este mínimo antes de rendirse. */
const MIN_BATCH = 10
/** Vueltas como mucho en una sincronización (500 registros por bajada: 50.000 registros). */
const MAX_ROUNDS = 100
/** Vueltas seguidas sin avanzar antes de parar y esperar. */
const STUCK_ROUNDS = 3
/** Esperas tras un fallo (red o servidor), cada vez más largas. */
const BACKOFF = [15_000, 30_000, 60_000, 120_000, 300_000]
/**
 * Cada cuánto se miran los cambios de los otros dispositivos: cada minuto
 * mientras se usa (la ventana tiene el foco) y cada 5 minutos si solo está a la
 * vista. Además, al volver a la app o a la ventana. (Pedido por el usuario el
 * 23-12-2026: «hay que actualizar para ver los cambios»; en escritorio la
 * pestaña no deja de verse al cambiar de ventana, solo pierde el foco.)
 */
const FOCUSED_INTERVAL = 60_000
const VISIBLE_INTERVAL = 5 * 60_000
/** Al volver, «visible» y «foco» suelen llegar juntos: no se repite si la última empezó hace menos de esto. */
const RETURN_THROTTLE = 2_000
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
  // Modo sincronización: comprueba sin cambiar nada que la app pueda escribir (src/backup/sanitize.ts).
  if (w.kind === 'book') clean = sanitizeBook(data, today(), { sync: true }) as unknown as Row | null
  else if (w.kind === 'reading') clean = sanitizeReading(data, { sync: true }) as unknown as Row | null
  else if (w.kind === 'settings' && data.id === DEFAULT_SETTINGS.id) clean = sanitizeSettings(data, DEFAULT_SETTINGS) as unknown as Row | null
  if (!clean || clean.id !== w.id || clean.id !== data.id) return null
  if (w.kind === 'settings') (clean as unknown as Settings).deleted = 0
  // Con los relojes del servidor tal cual. (El 23-12-2026 se quitaba el reloj a lo que la limpieza cambiaba:
  // ganaba siempre el valor viejo de aquí y la sincronización no acababa nunca. Ahora la limpieza no cambia
  // nada que la app pueda escribir, y lo que cambie, si llega algo inválido, se queda con el reloj del servidor.)
  clean.clocks = cleanClocks(data.clocks)
  return clean
}

/**
 * Los pendientes de subir, hasta el tope de registros y de bytes.
 *
 * Cada libro va en la misma petición que sus lecturas pendientes (el servidor la escribe de una vez): si
 * no, otro dispositivo que sincronizara a media subida recibiría un «Leyendo» sin su lectura y lo pasaría
 * a «Pendiente». Si un libro y sus lecturas no caben en una petición, van antes las lecturas: sueltas, a
 * quien aún no tiene el libro no le cambian nada.
 */
function collectDirty(maxRecords: number, maxBytes: number, skip: Set<string>): Promise<WireRecord[]> {
  // En una transacción: un libro y sus lecturas, del mismo momento.
  return db.transaction('r', db.books, db.readings, db.settings, async () => {
    const out: WireRecord[] = []
    let bytes = 0
    const wire = (kind: RecordKind, row: Row): WireRecord => ({ kind, id: row.id, data: stripLocal(row) })
    const wanted = (kind: RecordKind, rows: Row[]) => rows.filter((r) => r.dirty && !skip.has(`${kind}:${r.id}`))
    const pending = async (kind: RecordKind, limit: number) =>
      wanted(kind, await TABLES[kind]().where('dirty').equals(1).limit(limit).toArray())
    /** Los añade todos o ninguno. Un registro solo entra siempre en una petición vacía, aunque pase de bytes. */
    const add = (records: WireRecord[]): boolean => {
      const size = records.reduce((n, r) => n + JSON.stringify(r.data).length, 0)
      const alone = !out.length && records.length === 1
      if (out.length + records.length > maxRecords || (bytes + size > maxBytes && !alone)) return false
      bytes += size
      out.push(...records)
      return true
    }

    for (const row of await pending('settings', maxRecords + skip.size)) if (!add([wire('settings', row)])) return out

    for (const row of await pending('book', maxRecords + skip.size)) {
      // Solo las lecturas de los libros que se van a subir, por su índice.
      const readings = wanted('reading', (await TABLES.reading().where('bookId').equals(row.id).toArray()) as Row[])
      const group = [...readings.map((r) => wire('reading', r)), wire('book', row)]
      if (add(group)) continue
      // No cabe ni en una petición vacía: las lecturas que quepan; el libro, cuando ya no quede ninguna.
      if (!out.length) for (const record of group) if (!add([record])) break
      return out
    }

    // Lo que quede de sitio, para las lecturas cuyo libro no está pendiente (o está apartado, o ya no existe).
    const sent = new Set(out.filter((r) => r.kind === 'reading').map((r) => r.id))
    for (const row of await pending('reading', maxRecords + skip.size + sent.size))
      if (!sent.has(row.id) && !add([wire('reading', row)])) break
    return out
  })
}

/** Cuántos de los registros subidos siguen pendientes. */
async function stillDirty(sent: WireRecord[]): Promise<number> {
  let n = 0
  for (const s of sent) if ((await TABLES[s.kind]().get(s.id))?.dirty) n++
  return n
}

async function countDirty(): Promise<number> {
  const counts = await Promise.all(KINDS.map((k) => TABLES[k]().where('dirty').equals(1).count()))
  return counts.reduce((a, b) => a + b, 0)
}

/**
 * Libros recibidos que faltan por revisar. En `meta`: el cursor se guarda página a página, así que si la
 * app se cierra a media bajada ya no vuelven a llegar.
 */
const NORMALIZE_KEY = 'normalizePending'
/** De cuántos en cuántos se revisan (cada tanda, dentro del plazo de `local`). */
const NORMALIZE_BATCH = 200

const pendingIds = async (): Promise<string[]> => ((await db.meta.get(NORMALIZE_KEY))?.value as string[] | undefined) ?? []

/**
 * Revisa los libros apuntados. Solo con la bajada completa: los libros llegan antes que sus lecturas, y con
 * media biblioteca un «Leyendo» aún sin lectura pasaría a «Pendiente» (encontrado al medir, fase 5).
 */
async function normalizePending(stale: () => boolean): Promise<void> {
  for (;;) {
    if (stale()) return
    const ids = await local(pendingIds(), 'revisar los libros')
    if (!ids.length) return
    const batch = ids.slice(0, NORMALIZE_BATCH)
    await local(normalizeBooks(batch), 'revisar los libros')
    const done = new Set(batch)
    await local(
      db.transaction('rw', db.meta, async () => db.meta.put({ key: NORMALIZE_KEY, value: (await pendingIds()).filter((id) => !done.has(id)) })),
      'revisar los libros',
    )
  }
}

/** Aplica la respuesta: quita la marca a lo subido que no cambió, funde lo que llega y apunta los libros por revisar. */
async function applyResponse(sent: WireRecord[], changes: WireRecord[], stale: () => boolean): Promise<boolean> {
  const affected = new Set<string>()
  let skipped = false
  await db.transaction('rw', db.books, db.readings, db.settings, db.meta, async () => {
    // Dentro de la transacción: si entretanto se desvinculó (y quizá se borraron los libros), no se escribe nada.
    if (stale()) {
      skipped = true
      return
    }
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
    if (affected.size) await db.meta.put({ key: NORMALIZE_KEY, value: [...new Set([...(await pendingIds()), ...affected])] })
  })
  return !skipped
}

/** Marca de que ya se puso el cursor a cero al estrenar los géneros. */
const GENRES_RESET_KEY = 'genresCursorReset'

/**
 * Una sola vez en la primera sincronización con géneros (fase 4): el cursor vuelve a 0 para bajarlo
 * todo otra vez. La versión anterior descartaba los campos que no conocía, y así se recuperan los
 * que otro dispositivo ya había subido. En un dispositivo sin vincular no cambia nada.
 */
async function resetCursorOnce(): Promise<void> {
  await db.transaction('rw', db.meta, async () => {
    if (await db.meta.get(GENRES_RESET_KEY)) return
    await db.meta.put({ key: GENRES_RESET_KEY, value: true })
    if ((await loadSyncState()).linked) await saveSyncState({ cursor: 0 })
  })
}

/* ------------------------------------------------------------- bucle */

/**
 * Plazo de las operaciones con la base de datos local. Normalmente tardan
 * milisegundos; si otra pestaña de Incipit se quedó congelada a medias
 * (Android congela las de segundo plano), la base de datos puede no responder
 * nunca. Pasado el plazo se avisa en vez de quedarse esperando.
 */
export const LOCAL_TIMEOUT = 10_000

/** Espera una operación local, con plazo: si no responde, error `blocked`. */
export function local<T>(work: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      syncLog(`la base de datos local no responde (${what}, ${LOCAL_TIMEOUT / 1000} s)`)
      reject(new SyncApiError('blocked'))
    }, LOCAL_TIMEOUT)
  })
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer))
}

/** La sincronización en marcha y la generación en la que empezó. */
let running: { epoch: number; promise: Promise<void> } | null = null
let queued: Promise<void> | null = null
let timer: ReturnType<typeof setTimeout> | undefined
let failures = 0
/**
 * Generación: sube al vincular, al desvincular y al pedir «Sincronizar ahora».
 * Una sincronización que empezó en otra generación (la que estaba en marcha al
 * desvincular, o una que se quedó colgada) ya no escribe nada ni se espera.
 */
let epoch = 0

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden'

/**
 * Sincroniza ya. Si ya hay una en marcha, se encadena otra que empieza al
 * terminar aquella, y la promesa es la de esa segunda: quien la pide (activar,
 * vincular) espera a una sincronización que ve sus cambios, no a una anterior.
 *
 * Con `force` («Sincronizar ahora») se empieza de cero aunque haya otra en
 * marcha: si aquella se quedó colgada, no se la espera.
 */
export function syncNow(opts: { force?: boolean; allowHidden?: boolean } = {}): Promise<void> {
  clearTimeout(timer)
  pendingChange = false
  if (opts.force) {
    epoch++
    queued = null
    full = null
    return start(true)
  }
  // Una de otra generación (la de antes de desvincular o vincular) no se espera: se descarta sola.
  if (!running || running.epoch !== epoch) return start(!!opts.allowHidden)
  // La encadenada conserva «aunque no se vea»: un cambio hecho justo antes de ocultar la pestaña sube.
  queuedHidden ||= !!opts.allowHidden
  queued ??= running.promise.then(() => {
    queued = null
    const allowHidden = queuedHidden
    queuedHidden = false
    return syncNow({ allowHidden })
  })
  return queued
}

let queuedHidden = false

/** Hay un cambio local esperando su subida (los 2 s tras el cambio). */
let pendingChange = false

/** Cuándo empezó la última sincronización (para los avisos de volver y el intervalo). */
let lastStart = 0

/**
 * Sin espacio en la cuenta (`quota`) o en el servidor (`serverFull`): no se sube más, pero se sigue
 * bajando (leer no ocupa). Lo de aquí queda pendiente y el error, a la vista. Se vuelve a probar a subir
 * al abrir la app o con «Sincronizar ahora».
 */
let full: 'quota' | 'serverFull' | null = null

/**
 * Tras chocar con un límite del servidor, hasta cuándo no se reintenta solo: el
 * límite diario (hasta las 00:00 UTC), demasiadas peticiones (un minuto) o sin
 * espacio incluso para bajar (hasta abrir otra vez la app). Lo respetan todos los
 * avisos automáticos (volver a la app, el intervalo, un cambio local);
 * «Sincronizar ahora» y abrir la app, no.
 */
let holdUntil = 0
const held = () => Date.now() < holdUntil
/**
 * Tras un fallo pasajero (sin red, el servidor falla), cuándo toca el reintento.
 * Solo lo respeta el intervalo: volver a la app, un cambio local o recuperar la
 * conexión sí prueban antes. Es el caso de siempre: el móvil, dormido, falló al
 * sincronizar, y al volver a la app tiene que mirar (pedido por el usuario el
 * 23-12-2026: «lo normal es hacer cambios en uno y visitar el otro al rato»).
 */
let retryAt = 0

function start(force: boolean): Promise<void> {
  lastStart = Date.now()
  const entry = { epoch, promise: Promise.resolve() }
  entry.promise = run(force).finally(() => {
    if (running === entry) running = null
  })
  running = entry
  return entry.promise
}

/**
 * Sincroniza dentro de `delay` ms (si no hay otra antes). Con `ownChange` (un
 * cambio hecho en esta pestaña) se sube aunque la pestaña ya no se vea.
 */
export function scheduleSync(delay = AFTER_CHANGE, ownChange = false): void {
  clearTimeout(timer)
  pendingChange = ownChange
  timer = setTimeout(() => void syncNow({ allowHidden: ownChange }), delay)
}

async function run(force: boolean): Promise<void> {
  const mine = epoch
  const stale = () => mine !== epoch
  // Solo sincroniza la pestaña que se ve: así varias pestañas abiertas no se pisan
  // (al volver a una, se sincroniza en ese momento). Sus propios cambios sí los sube.
  if (hidden() && !force) return
  let state: SyncState | undefined
  try {
    await local(resetCursorOnce(), 'preparar la versión nueva')
    state = await local(loadSyncState(), 'leer el estado')
    if (!state.linked) {
      if (!stale()) setSyncStatus({ phase: state.lost ? 'lost' : 'off' })
      return
    }
    // Progreso para la interfaz: cuántos cambios hay que subir y cuántos se han subido y recibido.
    const total = await local(countDirty(), 'contar los cambios')
    let sentCount = 0
    let received = 0
    const progress = (): SyncProgress => ({ sent: Math.min(sentCount, total), total, received })
    if (stale()) return
    syncLog(`sincronización: empieza (${total} cambios por subir${force ? ', a mano' : ''})`)
    // Sin espacio, solo se baja: el aviso sigue a la vista, no «Sincronizando…».
    if (!full) setSyncStatus({ phase: 'syncing', lastSync: state.lastSync, progress: progress() })
    let maxRecords: number = LIMITS.pushBatch
    let maxBytes = PUSH_BYTES
    const skip = new Set<string>()
    let finished = false
    // Vueltas seguidas en las que todo lo subido sigue pendiente después (no avanza).
    let stuck = 0
    for (let round = 0; round < MAX_ROUNDS; round++) {
      const sent = full ? [] : await local(collectDirty(maxRecords, maxBytes, skip), 'preparar la subida')
      let res
      try {
        res = await api.sync({ cursor: state.cursor, changes: sent })
      } catch (e) {
        // Sin espacio para lo que se sube: se repite sin subir nada, con el mismo cursor. Si tampoco así, error.
        if (e instanceof SyncApiError && (e.code === 'quota' || e.code === 'serverFull') && sent.length) {
          if (stale()) return
          full = e.code
          syncLog(`sincronización: error ${e.code}; se sigue solo bajando`)
          continue
        }
        // Un fallo del servidor con un lote grande puede ser que se pasó de CPU (error 1102 de
        // Cloudflare): se parte y se repite enseguida, en vez de reintentar siempre el mismo lote.
        if (e instanceof SyncApiError && e.code === 'server' && sent.length > MIN_BATCH) {
          maxRecords = Math.max(MIN_BATCH, Math.floor(sent.length / 2))
          maxBytes = Math.max(10_000, Math.floor(maxBytes / 2))
          syncLog(`sincronización: el servidor falló con ${sent.length} registros; se prueba con ${maxRecords}`)
          continue
        }
        // Un lote que el servidor no acepta (por tamaño, o porque un registro no le vale): se parte. Un
        // registro solo que no admite se aparta, para que no bloquee lo demás para siempre.
        if (e instanceof SyncApiError && (e.code === 'tooLarge' || (e.code === 'badRequest' && sent.length > 0))) {
          if (e.code === 'badRequest') syncLog(`sincronización: el servidor no admite el lote (${sent.length} registros); se parte`)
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
      if (!(await local(applyResponse(sent, res.changes, stale), 'guardar lo recibido'))) return
      // El cursor, también con la comprobación dentro de la transacción: una sincronización de antes de
      // desvincular y volver a vincular no puede dejar su cursor en el estado nuevo.
      const saved = await local(saveSyncState({ cursor: res.cursor }, () => !stale()), 'guardar el cursor')
      if (!saved) return
      state = saved
      if (!res.more) await normalizePending(stale)
      sentCount += sent.length
      received += res.changes.length
      if (stale()) return
      if (!full) setSyncStatus({ phase: 'syncing', lastSync: state.lastSync, progress: progress() })
      const left = await local(countDirty(), 'contar los cambios')
      if (!res.more && (full || left - skip.size <= 0)) {
        finished = true
        break
      }
      // Freno: si lo subido vuelve igual de pendiente vuelta tras vuelta (algo que nunca coincide entre
      // aquí y el servidor), se para y se espera, en vez de pedir sin fin (pasó el 24-12-2026).
      stuck = sent.length && !res.more && (await local(stillDirty(sent), 'contar los cambios')) === sent.length ? stuck + 1 : 0
      if (stuck >= STUCK_ROUNDS) {
        syncLog(`sincronización: no avanza (${sent.length} registros vuelven igual de pendientes); se espera`)
        throw new SyncApiError('server')
      }
    }
    if (stale()) return
    if (!finished) {
      // Queda más (una subida o una bajada enormes): sigue en otra sincronización, sin dar esta por hecha.
      syncLog(`sincronización: ${MAX_ROUNDS} vueltas sin acabar (${sentCount} subidos, ${received} recibidos); sigue enseguida`)
      scheduleSync(1000, true)
      return
    }
    failures = 0
    holdUntil = 0
    retryAt = 0
    // Con cambios que no caben, no está sincronizado. Si ya no queda ninguno pendiente, sí.
    if (full && (await local(countDirty(), 'contar los cambios')) > 0) {
      syncLog(`sincronización: bajada hecha (${received} recibidos); lo de aquí no cabe`)
      if (received) notifyReceived()
      setSyncStatus({ phase: 'error', error: full, lastSync: state.lastSync })
      return
    }
    full = null
    state = await local(saveSyncState({ lastSync: Date.now() }), 'guardar la hora')
    syncLog(`sincronización: hecha (${sentCount} subidos, ${received} recibidos)`)
    if (received) notifyReceived()
    setSyncStatus(skip.size ? { phase: 'error', error: 'tooLarge', skipped: skip.size, lastSync: state.lastSync } : { phase: 'idle', lastSync: state.lastSync })
  } catch (e) {
    if (!stale()) await handleError(e, state?.lastSync)
  }
}

async function handleError(e: unknown, lastSync?: number): Promise<void> {
  const code = e instanceof SyncApiError ? e.code : 'server'
  syncLog(`sincronización: error ${code}${e instanceof SyncApiError ? '' : ` (${e instanceof Error ? e.message : String(e)})`}`)
  if (code === 'unauthorized') return markLost()
  const offline = code === 'network' || (typeof navigator !== 'undefined' && navigator.onLine === false)
  setSyncStatus({ phase: offline ? 'offline' : 'error', error: code, lastSync })
  // Sin espacio incluso sin subir nada: reintentar no sirve; se vuelve a probar al abrir la app o a mano.
  if (code === 'quota' || code === 'serverFull') {
    holdUntil = Infinity
    return
  }
  if (code === 'dailyLimit' || code === 'tooMany') {
    // Límite diario del plan gratuito: hasta que se reinicie (00:00 UTC), con unos minutos al azar
    // para que no vuelvan todos los dispositivos a la vez. Nuestro límite por minuto: un minuto.
    const wait = code === 'dailyLimit' ? nextLimitReset() - Date.now() + 60_000 + Math.random() * 240_000 : 60_000
    holdUntil = Date.now() + wait
    return scheduleSync(wait)
  }
  const wait = BACKOFF[Math.min(failures, BACKOFF.length - 1)]!
  failures++
  retryAt = Date.now() + wait
  scheduleSync(wait)
}

/* ------------------------------------------------------ vincular y desvincular */

/**
 * La sesión ya no existe: se desvinculó desde otro dispositivo o se borraron los datos. Lo puede
 * descubrir una sincronización o un botón de la pantalla. La clave se olvida también (si el
 * dispositivo se perdió, que no sirva para volver a entrar).
 */
export async function markLost(): Promise<void> {
  epoch++
  clearTimeout(timer)
  setSyncStatus({ phase: 'lost' })
  await local(resetSyncState({ lost: true }), 'desvincular').catch(() => undefined)
}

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
  syncLog('vincular: empieza')
  full = null
  holdUntil = 0
  retryAt = 0
  await local(resetSyncState({ linked: true, cursor: 0, linkedAt: Date.now(), ...patch }), 'guardar la vinculación')
  await local(markAllDirty(), 'marcar la biblioteca para subirla')
  failures = 0
  await syncNow()
}

/** Deja de sincronizar en este dispositivo. Con `erase`, también borra sus libros y lecturas. */
export async function stopLinked(erase = false): Promise<void> {
  epoch++
  clearTimeout(timer)
  syncLog(`desvincular: guardar en local${erase ? ' y borrar los libros' : ''}`)
  full = null
  holdUntil = 0
  retryAt = 0
  await local(resetSyncState(), 'guardar la desvinculación')
  if (erase) await local(db.transaction('rw', db.books, db.readings, async () => Promise.all([db.books.clear(), db.readings.clear()])), 'borrar los libros')
  setSyncStatus({ phase: 'off' })
  syncLog('desvincular: hecho')
}

/* ------------------------------------------------------------- arranque */

let started = false

/** Cookie compañera de la sesión (sin HttpOnly): hay sesión aunque iOS haya borrado los datos de la web. */
export function hasLinkedCookie(): boolean {
  return typeof document !== 'undefined' && /(?:^|;\s*)incipit_linked=1(?:;|$)/.test(document.cookie)
}

/**
 * Arranca la sincronización en segundo plano: al abrir, tras cada cambio local,
 * al volver a la app o a la ventana, al recuperar la conexión, cada minuto
 * mientras se usa y cada 5 minutos si solo está a la vista.
 */
export async function initSync(): Promise<void> {
  if (started) return
  started = true
  // Los avisos primero: si la base de datos tarda (o no responde), que no se queden sin poner.
  setLocalChangeListener(() => {
    // Tras un error, el cambio espera al reintento ya previsto (y no lo pisa).
    if (getSyncStatus().phase !== 'off' && getSyncStatus().phase !== 'lost' && !held()) scheduleSync(AFTER_CHANGE, true)
  })
  const onReturn = () => {
    if (Date.now() - lastStart > RETURN_THROTTLE && !held()) void syncIfLinked()
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') onReturn()
    // Al irse a otra app con un cambio sin subir: se sube ya, antes de que Android congele la pestaña.
    else if (pendingChange && !held()) void syncNow({ allowHidden: true })
  })
  // En escritorio, cambiar de ventana no oculta la pestaña: se mira al recuperar el foco.
  addEventListener('focus', onReturn)
  // Y al volver con «atrás» a una página guardada en la caché del navegador.
  addEventListener('pageshow', (e) => {
    if (e.persisted) onReturn()
  })
  addEventListener('online', () => {
    if (!held()) void syncIfLinked()
  })
  setInterval(() => {
    if (document.visibilityState !== 'visible' || held() || Date.now() < retryAt) return
    const every = document.hasFocus() ? FOCUSED_INTERVAL : VISIBLE_INTERVAL
    if (Date.now() - lastStart >= every) void syncIfLinked()
  }, 15_000)
  const state = await local(loadSyncState(), 'leer el estado al abrir').catch(() => null)
  if (!state) return void syncNow()
  if (!state.linked && hasLinkedCookie()) {
    // La sesión sigue pero los datos locales no (iOS borra las webs que no se usan): se baja todo.
    await startLinked().catch(() => undefined)
  } else if (state.linked) {
    void syncNow()
  } else {
    setSyncStatus({ phase: state.lost ? 'lost' : 'off' })
  }
}

async function syncIfLinked(): Promise<void> {
  const state = await local(loadSyncState(), 'leer el estado').catch(() => null)
  if (!state || state.linked) await syncNow()
}
