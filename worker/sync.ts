/**
 * `POST /api/sync` (docs/v2/sincronizacion.md §4): una sola petición sube y baja.
 *
 *   → { cursor, changes: [{ kind, id, data }] }          hasta LIMITS.pushBatch registros
 *   ← { cursor, changes: [{ kind, id, data }], more }    hasta LIMITS.pullBatch registros
 *
 * En el servidor:
 *  1. Lee de una vez los registros que llegan (`json_each`: una consulta).
 *  2. Funde cada uno con el guardado (`mergeRecords`, la misma función que en la
 *     app). Si el resultado es lo que ya había, no escribe.
 *     Antes de escribir, las cuotas: registros por cuenta y bytes por cuenta
 *     (`users.bytes`, que mantienen exacto los triggers de schema.ts).
 *  3. Escribe todo en un `batch` (una transacción, que cuenta como una sola
 *     consulta): sube `users.seq` y da a cada registro escrito un `seq` nuevo.
 *     Cada escritura es condicional (`WHERE records.seq = <el leído>`): si otro
 *     dispositivo escribió entre medias, no se aplica y se vuelve a fundir.
 *  4. Baja los registros con `seq > cursor`, salvo los que son exactamente lo que
 *     este dispositivo acaba de mandar, más los que mandó y quedaron distintos al
 *     fundirse. El cursor nuevo es el `seq` del último registro recorrido.
 *
 * Límites de D1 en el plan gratuito: 50 consultas por petición (aquí, como mucho
 * unas 12), 100 parámetros por sentencia (aquí, 6) y 10 ms de CPU: la bajada se
 * monta con el JSON guardado, sin volver a analizarlo ni serializarlo.
 */
import { canonical, type Clocks, clocksOf, META_FIELDS, mergeRecords, type SyncRecord } from '../src/sync/merge'
import { LIMITS, RECORD_KINDS, type RecordKind } from '../src/sync/protocol'
import { ApiError, jsonText, readJson } from './http'
import { type Ctx, requireSession } from './session'

/** Reintentos de la fusión para las escrituras que pisó otro dispositivo. */
export const MERGE_RETRIES = 3
/** Tope de bytes de los registros de una bajada (además de LIMITS.pullBatch): con registros grandes, se pagina antes. */
export const PULL_BYTES = 4_000_000

interface Incoming {
  kind: RecordKind
  id: string
  /** `kind:id` (el tipo nunca lleva `:`, así que no hay ambigüedad). */
  key: string
  /** El registro tal como llega (si venía repetido, ya fundido). */
  data: SyncRecord
  /** Su JSON canónico (claves ordenadas, sin `dirty`): lo que este dispositivo tiene tras mandarlo. */
  sent: string
}

interface Stored {
  seq: number
  data: string
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

const keyOf = (kind: string, id: string): string => `${kind}:${id}`

/** Bytes en UTF-8 de un texto (sin codificarlo si la cuenta rápida ya basta). */
function utf8Length(text: string, limit: number): number {
  if (text.length * 3 <= limit) return text.length
  return new TextEncoder().encode(text).length
}

/**
 * Quita de `incoming` los campos que empatan con `stored` en reloj y en valor.
 * `mergeRecords` daría exactamente lo mismo (en un empate de valores iguales
 * gana el guardado, con su reloj), pero para decidirlo pasa los dos valores por
 * `stableJson`, que es lo más caro de la petición: un libro al que solo le
 * cambió un campo empata en todos los demás. Las pruebas comprueban la
 * equivalencia con registros al azar.
 */
export function dropTies(stored: SyncRecord, incoming: SyncRecord): SyncRecord {
  const cs = clocksOf(stored)
  const ci = clocksOf(incoming)
  let out: SyncRecord | null = null
  let clocks: Clocks | null = null
  for (const f of Object.keys(ci)) {
    if (META_FIELDS.has(f) || (cs[f] ?? 0) !== ci[f]) continue
    const a = stored[f]
    const b = incoming[f]
    if (a !== b && (!a || !b || typeof a !== 'object' || typeof b !== 'object' || JSON.stringify(a) !== JSON.stringify(b))) continue
    if (!out || !clocks) {
      clocks = { ...ci }
      out = { ...incoming, clocks }
    }
    delete out[f]
    delete clocks[f]
  }
  return out ?? incoming
}

/** Valida la petición y normaliza los registros (los repetidos se funden). */
export function parseSyncRequest(body: Record<string, unknown>): { cursor: number; changes: Incoming[] } {
  const { cursor, changes } = body
  if (typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0) throw new ApiError('badRequest')
  if (!Array.isArray(changes)) throw new ApiError('badRequest')
  if (changes.length > LIMITS.pushBatch) throw new ApiError('tooLarge')
  const byKey = new Map<string, Incoming>()
  for (const change of changes as unknown[]) {
    if (!isPlainObject(change)) throw new ApiError('badRequest')
    const { kind, id, data } = change
    if (typeof kind !== 'string' || !RECORD_KINDS.includes(kind as RecordKind)) throw new ApiError('badRequest')
    if (typeof id !== 'string' || !id || id.length > LIMITS.idLength) throw new ApiError('badRequest')
    if (!isPlainObject(data) || data.id !== id) throw new ApiError('badRequest')
    if (typeof data.updatedAt !== 'number' || !Number.isFinite(data.updatedAt)) throw new ApiError('badRequest')
    const clocks = data.clocks
    if (!isPlainObject(clocks)) throw new ApiError('badRequest')
    for (const t of Object.values(clocks)) if (typeof t !== 'number' || !Number.isFinite(t)) throw new ApiError('badRequest')
    // `__proto__` como campo no tiene sentido y se perdería al fundir.
    if (Object.hasOwn(data, '__proto__') || Object.hasOwn(clocks, '__proto__')) throw new ApiError('badRequest')

    const key = keyOf(kind, id)
    const prev = byKey.get(key)
    // `canonical` ya quita `dirty` (es de cada dispositivo). No se normaliza más
    // (fundirlo consigo mismo costaba la mitad de la CPU de la petición).
    const record = prev ? mergeRecords(prev.data, data as SyncRecord) : (data as SyncRecord)
    const sent = canonical(record)
    // El tamaño se mide sobre el mismo JSON que se guardaría.
    if (utf8Length(sent, LIMITS.recordBytes) > LIMITS.recordBytes) throw new ApiError('tooLarge')
    byKey.set(key, { kind: kind as RecordKind, id, key, data: record, sent })
  }
  return { cursor, changes: [...byKey.values()] }
}

/** Los registros guardados de los que llegan, en una consulta. */
async function readStored(db: D1Database, userId: string, items: Incoming[]): Promise<Map<string, Stored>> {
  // CROSS JOIN: recorre la lista que llega y busca cada uno por la clave primaria.
  const { results } = await db
    .prepare(
      `SELECT r.kind, r.id, r.seq, r.data FROM json_each(?2) AS j CROSS JOIN records AS r
       WHERE r.user_id = ?1 AND r.kind = json_extract(j.value, '$[0]') AND r.id = json_extract(j.value, '$[1]')`,
    )
    .bind(userId, JSON.stringify(items.map((c) => [c.kind, c.id])))
    .all<{ kind: string; id: string; seq: number; data: string }>()
  return new Map(results.map((r) => [keyOf(r.kind, r.id), { seq: r.seq, data: r.data }]))
}

/**
 * Escritura condicional de un registro. El `seq` nuevo sale del contador del
 * usuario, que la primera sentencia del batch ya ha subido: ?5 es la distancia
 * desde el final del tramo reservado. ?6 es el `seq` leído (NULL si no existía).
 */
const UPSERT = `INSERT INTO records (user_id, kind, id, seq, data)
  VALUES (?1, ?2, ?3, (SELECT seq FROM users WHERE id = ?1) - ?5, ?4)
  ON CONFLICT (user_id, kind, id) DO UPDATE SET seq = excluded.seq, data = excluded.data
  WHERE records.seq = ?6`

export async function sync(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const body = await readJson(ctx.request)
  const { cursor: requested, changes } = parseSyncRequest(body)
  const db = ctx.env.DB
  const uid = session.userId

  // Cómo queda cada registro recibido tras esta petición (JSON canónico).
  const final = new Map<string, string>()
  let pending = changes
  let quotaChecked = false
  // Lo que ocupan sus registros (users.bytes, que mantienen los triggers), más lo
  // que ya escribió esta petición en intentos anteriores.
  let bytes = session.userBytes
  for (let attempt = 0; pending.length; attempt++) {
    if (attempt > MERGE_RETRIES) {
      // Otro dispositivo sigue escribiendo los mismos registros: mejor que el cliente reintente.
      throw new ApiError('server')
    }
    const stored = await readStored(db, uid, pending)
    if (!quotaChecked) {
      const fresh = pending.reduce((n, c) => (stored.has(c.key) ? n : n + 1), 0)
      if (fresh) {
        const row = await db.prepare(`SELECT COUNT(*) AS n FROM records WHERE user_id = ?1`).bind(uid).first<{ n: number }>()
        if ((row?.n ?? 0) + fresh > LIMITS.recordsPerUser) throw new ApiError('quota')
        quotaChecked = true
      }
    }
    const writes: { item: Incoming; text: string; expected: number | null; before: number }[] = []
    for (const item of pending) {
      const old = stored.get(item.key)
      if (!old) {
        writes.push({ item, text: item.sent, expected: null, before: 0 })
        continue
      }
      if (old.data === item.sent) {
        final.set(item.key, old.data)
        continue
      }
      const prev = JSON.parse(old.data) as SyncRecord
      const merged = canonical(mergeRecords(prev, dropTies(prev, item.data)))
      if (merged === old.data) final.set(item.key, old.data)
      else writes.push({ item, text: merged, expected: old.seq, before: old.data.length })
    }
    if (!writes.length) break
    // Cuota de bytes: cuentan los crecimientos (encoger o borrar campos siempre se puede).
    // `length` de JS cuenta unidades UTF-16, nunca menos que el `length` de SQLite.
    const growth = writes.reduce((sum, w) => sum + Math.max(0, w.text.length - w.before), 0)
    if (growth > 0 && bytes + growth > LIMITS.bytesPerUser) throw new ApiError('quota')
    const n = writes.length
    const results = await db.batch([
      db.prepare(`UPDATE users SET seq = seq + ?2 WHERE id = ?1`).bind(uid, n),
      ...writes.map((w, i) => db.prepare(UPSERT).bind(uid, w.item.kind, w.item.id, w.text, n - 1 - i, w.expected)),
    ])
    pending = []
    writes.forEach((w, i) => {
      if (results[i + 1]!.meta.changes > 0) {
        final.set(w.item.key, w.text)
        bytes += w.text.length - w.before
      } else pending.push(w.item)
    })
  }

  // Un cursor por delante del contador viene de otra cuenta o de una base vaciada: se baja todo.
  const cursor = requested > session.userSeq ? 0 : requested
  const sent = new Map(changes.map((c) => [c.key, c.sent]))
  // Lo que mandó y quedó distinto al fundirse vuelve siempre, aunque no quepa en esta página.
  const merged = changes.filter((c) => final.get(c.key) !== c.sent)
  const limit = LIMITS.pullBatch - merged.length
  const { results: rows } = await db
    .prepare(`SELECT kind, id, seq, data FROM records WHERE user_id = ?1 AND seq > ?2 ORDER BY seq LIMIT ?3`)
    .bind(uid, cursor, limit + 1)
    .all<{ kind: string; id: string; seq: number; data: string }>()

  let more = rows.length > limit
  let next = cursor
  let pulled = 0
  const out: string[] = []
  const included = new Set<string>()
  const entry = (kind: string, id: string, data: string): string => `{"kind":${JSON.stringify(kind)},"id":${JSON.stringify(id)},"data":${data}}`
  for (const r of rows.slice(0, limit)) {
    if (pulled >= PULL_BYTES) {
      more = true
      break
    }
    next = r.seq
    const key = keyOf(r.kind, r.id)
    // El eco: es exactamente lo que este dispositivo acaba de mandar.
    if (sent.get(key) === r.data) continue
    included.add(key)
    out.push(entry(r.kind, r.id, r.data))
    pulled += r.data.length
  }
  for (const c of merged) if (!included.has(c.key)) out.push(entry(c.kind, c.id, final.get(c.key)!))
  return jsonText(`{"cursor":${next},"changes":[${out.join(',')}],"more":${more}}`)
}
