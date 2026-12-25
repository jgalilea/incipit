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
 *
 * Lo que escribe una tarea automática (completar, emparejar, unificar, cambiar de país) lleva la
 * marca `AUTOMATIC` y recibe un **reloj débil**: el anterior del campo más uno, no la hora. Así lo que
 * el usuario haga en cualquier dispositivo gana siempre, se hiciera cuando se hiciera.
 *
 * Lo que el usuario decide lleva además `BY_USER` con los campos que van juntos (src/lib/groups.ts):
 * todos reciben la hora, aunque su valor no cambie o estén vacíos.
 */
import type { DBCore, DBCoreMutateRequest, DBCoreTable, Middleware } from 'dexie'
import { stamp } from '../db/stamp'
import { clocksOf, touchClocks, type SyncRecord } from './merge'

/** Tablas locales que se sincronizan. */
export const SYNCED_TABLES = new Set(['books', 'readings', 'settings'])

/** Marca de las escrituras del motor de sincronización (no se guarda). */
export const FROM_SYNC = '__fromSync'

/** Marca de las escrituras automáticas (no se guarda): todos sus campos, o solo los de la lista. */
export const AUTOMATIC = '__auto'

/** El registro, marcado como escrito por una tarea automática. */
export const automatic = <T extends object>(value: T, fields?: string[]): T => ({ ...value, [AUTOMATIC]: fields ?? true })

/** Marca de los campos que el usuario acaba de decidir (no se guarda). */
export const BY_USER = '__byUser'

/** El registro, con los campos que el usuario decide ahora aunque no cambien de valor. */
export const byUser = <T extends object>(value: T, fields: string[]): T => ({ ...value, [BY_USER]: fields })

type Stored = SyncRecord & { dirty?: 0 | 1; [FROM_SYNC]?: true; [AUTOMATIC]?: true | string[]; [BY_USER]?: string[] }

function maxClock(rec: SyncRecord): number {
  let m = rec.updatedAt || 0
  for (const t of Object.values(clocksOf(rec))) if (t > m) m = t
  return m
}

/** El registro que se va a guardar, con sus relojes y su marca de pendiente. */
export function withClocks(before: Stored | undefined, written: Stored): Stored {
  const { [AUTOMATIC]: auto, [BY_USER]: chosen, ...value } = written as Stored & { id: string; updatedAt: number }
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
  const clocks = touchClocks(before, value as Stored, at)
  if (auto) {
    const old = before ? clocksOf(before) : {}
    // Los que cambian son los que han recibido `at` (mayor que todo lo anterior).
    for (const k of Object.keys(clocks)) if (clocks[k] === at && (auto === true || auto.includes(k))) clocks[k] = (old[k] ?? 0) + 1
  }
  for (const k of chosen ?? []) clocks[k] = at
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
