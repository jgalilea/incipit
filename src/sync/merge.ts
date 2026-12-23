/**
 * Fusión de dos versiones de un registro: gana el último cambio de cada campo
 * (decidido con el usuario el 23-12-2026; diseño en docs/v2/sincronizacion.md §3).
 *
 * Cada registro sincronizable lleva `clocks`: para cada campo, cuándo cambió por
 * última vez. Un campo quitado conserva su reloj, así que «quitar» también viaja.
 * La misma función se usa en el navegador y en el Worker: es pura y no depende
 * de nada más.
 */

export type Clocks = Record<string, number>

/** Lo mínimo que tiene todo registro sincronizable. */
export interface SyncRecord {
  id: string
  updatedAt: number
  clocks?: Clocks
  [field: string]: unknown
}

/** Campos que no se funden: identidad, metadatos de la fusión y lo que es solo de este dispositivo. */
export const META_FIELDS: ReadonlySet<string> = new Set(['id', 'clocks', 'updatedAt', 'dirty'])

/** Los campos con valor de un registro (sin los metadatos). */
export function dataFields(rec: Record<string, unknown>): string[] {
  return Object.keys(rec).filter((k) => !META_FIELDS.has(k) && rec[k] !== undefined)
}

/**
 * Relojes de un registro. Uno sin relojes (anterior a la fase 3) cuenta como si
 * todos sus campos hubieran cambiado en su `updatedAt`.
 */
export function clocksOf(rec: SyncRecord): Clocks {
  if (rec.clocks) return rec.clocks
  const c: Clocks = {}
  for (const k of dataFields(rec)) c[k] = rec.updatedAt || 0
  return c
}

/** Copia con las claves de los objetos ordenadas (las listas conservan su orden). */
function sortDeep(v: unknown): unknown {
  if (!v || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map(sortDeep)
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(v).sort()) out[k] = sortDeep((v as Record<string, unknown>)[k])
  return out
}

/**
 * JSON estable (claves ordenadas): dos valores iguales dan el mismo texto.
 * Ordenar antes y serializar después es más del doble de rápido que hacerlo
 * con un `replacer`, y el Worker tiene 10 ms de CPU por petición.
 */
export function stableJson(value: unknown): string {
  if (value === undefined) return ''
  return JSON.stringify(sortDeep(value))
}

/**
 * Funde dos versiones del mismo registro. Para cada campo gana el de reloj
 * mayor; si empatan, el de mayor JSON (así los dos lados eligen lo mismo).
 * El resultado no lleva `dirty`: eso lo decide quien lo guarda.
 */
export function mergeRecords<T extends SyncRecord>(a: T, b: T): T {
  const ca = clocksOf(a)
  const cb = clocksOf(b)
  const fields = new Set([...Object.keys(ca), ...Object.keys(cb), ...dataFields(a), ...dataFields(b)])
  const out: Record<string, unknown> = { id: a.id }
  const clocks: Clocks = {}
  let updatedAt = Math.max(a.updatedAt || 0, b.updatedAt || 0)
  for (const f of fields) {
    if (META_FIELDS.has(f)) continue
    const ta = ca[f] ?? 0
    const tb = cb[f] ?? 0
    let fromA: boolean
    if (ta !== tb) fromA = ta > tb
    // Atajo: valores idénticos (lo normal en los campos que no cambiaron) no hace falta compararlos en JSON.
    else fromA = a[f] === b[f] || stableJson(a[f]) >= stableJson(b[f])
    const v = fromA ? a[f] : b[f]
    if (v !== undefined) out[f] = v
    const t = Math.max(ta, tb)
    if (t) clocks[f] = t
    if (t > updatedAt) updatedAt = t
  }
  out.clocks = clocks
  out.updatedAt = updatedAt
  return out as T
}

/** ¿Tienen los dos registros los mismos datos y relojes? (Sin mirar `dirty`.) */
export function sameRecord(a: SyncRecord, b: SyncRecord): boolean {
  return canonical(a) === canonical(b)
}

/** Texto canónico de un registro para compararlo o guardarlo (sin `dirty`). */
export function canonical(rec: SyncRecord): string {
  const { dirty: _dirty, ...rest } = rec as SyncRecord & { dirty?: unknown }
  return stableJson({ ...rest, clocks: clocksOf(rec) })
}

/**
 * Relojes nuevos tras un cambio local: los campos que cambian (o desaparecen)
 * toman `at`; los demás conservan el suyo.
 */
export function touchClocks(before: SyncRecord | undefined, after: Record<string, unknown>, at: number): Clocks {
  const base = before ? clocksOf(before) : {}
  const clocks: Clocks = { ...base }
  const fields = new Set([...dataFields(after), ...(before ? dataFields(before) : []), ...Object.keys(base)])
  for (const f of fields) {
    if (META_FIELDS.has(f)) continue
    const was = before ? before[f] : undefined
    if (!before || (was !== after[f] && stableJson(was) !== stableJson(after[f]))) {
      if (before || after[f] !== undefined) clocks[f] = at
    }
  }
  return clocks
}
