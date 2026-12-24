/**
 * Relojes por campo en cada escritura local (docs/v2/sincronizacion.md §3).
 *
 * Un *middleware* de Dexie (capa DBCore) en las tablas que se sincronizan: en
 * cada `put`/`add` compara con lo que había, pone `clocks[campo]` a la hora del
 * cambio en los campos que cambian y marca el registro como pendiente de subir
 * (`dirty = 1`). Así ninguna de las escrituras de la app tiene que saber nada
 * de la sincronización.
 *
 * Las escrituras del propio motor de sincronización (registros que llegan del
 * servidor, ya fundidos y con sus relojes) llevan la marca `FROM_SYNC`: se
 * guardan tal cual, sin la marca.
 */
import type { DBCore, DBCoreMutateRequest, DBCoreTable, Middleware } from 'dexie'
import { stamp } from '../db/stamp'
import { clocksOf, touchClocks, type SyncRecord } from './merge'

/** Tablas locales que se sincronizan. */
export const SYNCED_TABLES = new Set(['books', 'readings', 'settings'])

/** Marca de las escrituras del motor de sincronización (no se guarda). */
export const FROM_SYNC = '__fromSync'

type Stored = SyncRecord & { dirty?: 0 | 1; [FROM_SYNC]?: true }

function maxClock(rec: SyncRecord): number {
  let m = rec.updatedAt || 0
  for (const t of Object.values(clocksOf(rec))) if (t > m) m = t
  return m
}

/** El registro que se va a guardar, con sus relojes y su marca de pendiente. */
export function withClocks(before: Stored | undefined, value: Stored): Stored {
  if (value[FROM_SYNC]) {
    const { [FROM_SYNC]: _f, ...rest } = value
    return rest as Stored
  }
  // La hora del cambio: la que puso quien escribe (`stamp()` en el repositorio),
  // pero siempre posterior a todo lo que ya sabía el registro. Si otro dispositivo
  // tiene el reloj adelantado, un cambio hecho aquí después de ver el suyo tiene
  // que ganarle igualmente.
  let at = value.updatedAt || stamp()
  if (before) at = Math.max(at, maxClock(before) + 1)
  const clocks = touchClocks(before, value, at)
  const changed = !before || Object.keys(clocks).some((k) => clocks[k] !== clocksOf(before)[k])
  if (!changed) {
    // Nada cambió de verdad: se queda como estaba (también su `dirty`).
    return { ...value, clocks: before.clocks ?? clocksOf(before), updatedAt: before.updatedAt, dirty: before.dirty ?? 0 }
  }
  return { ...value, clocks, updatedAt: at, dirty: 1 }
}

let onLocalChange: (() => void) | null = null

/** Avisa de cada cambio local de verdad (el motor de sincronización programa una subida). */
export function setLocalChangeListener(fn: (() => void) | null): void {
  onLocalChange = fn
}

function wrapTable(table: DBCoreTable): DBCoreTable {
  return {
    ...table,
    async mutate(req: DBCoreMutateRequest) {
      if ((req.type !== 'put' && req.type !== 'add') || !req.values.length) return table.mutate(req)
      const keys = req.keys ?? req.values.map((v: Stored) => v.id)
      const before = (await table.getMany({ trans: req.trans, keys })) as (Stored | undefined)[]
      let local = false
      const values = req.values.map((v: Stored, i) => {
        const next = withClocks(before[i], v)
        if (!v[FROM_SYNC] && next.dirty === 1 && next.updatedAt !== before[i]?.updatedAt) local = true
        return next
      })
      const res = await table.mutate({ ...req, values })
      if (local) onLocalChange?.()
      return res
    },
  }
}

export const clocksMiddleware: Middleware<DBCore> = {
  stack: 'dbcore',
  name: 'incipit-clocks',
  create(down) {
    return {
      ...down,
      table(name) {
        const table = down.table(name)
        return SYNCED_TABLES.has(name) ? wrapTable(table) : table
      },
    }
  },
}
