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
 * Los datos de la edición van además juntos (`shareClock`): si no, al fundir dos dispositivos que
 * completaron el mismo libro quedaban las páginas de una edición con el título de otra.
 *
 * Lo que el usuario decide lleva además `BY_USER` con los campos que van juntos (src/lib/groups.ts):
 * todos reciben la hora, aunque su valor no cambie o estén vacíos.
 *
 * **Invariante:** lo que se escribe sin `AUTOMATIC` sobre un libro que ya existe nunca recibe un reloj al
 * que lo automático pueda llegar (`userTime`), dé igual lo rápido que sea el dispositivo o lo atrasado que
 * vaya su reloj. Todo lo que no decida el usuario tiene que ir marcado `automatic()`.
 */
import type { DBCore, DBCoreMutateRequest, DBCoreTable, Middleware } from 'dexie'
import { stamp } from '../db/stamp'
import { markOf, type ManualField } from '../lib/manual'
import { clocksOf, stableJson, touchClocks, type Clocks, type SyncRecord } from './merge'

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

/** Lo que describe la edición de un libro: lo que escribe lo automático de aquí se funde entero. */
const EDITION_DATA = ['editionId', 'workId', 'coverId', 'title', 'authors', 'pages', 'publisher', 'year', 'isbn', 'language', 'originalYear', 'enrichedAt']

/**
 * Un reloj débil es un contador (los relojes en milisegundos pasan de un billón desde 2001) o, en un
 * campo que ya venía al dar de alta el libro, el del alta más las escrituras automáticas: nadie lo ha
 * decidido después. El margen de un segundo desde el alta cubre esas sumas de uno en uno, y es
 * demasiado corto para un cambio hecho a mano. Caben unos 60 cambios de edición (`EDITION_STEP`).
 */
const isWeak = (clock: number, created: number) => clock < 1e12 || (clock >= created && clock < created + 1000)

/** Nadie ha decidido este campo del registro: su reloj es débil. */
export function isUndecided(rec: SyncRecord, field: string): boolean {
  const clocks = clocksOf(rec)
  return isWeak(clocks[field] ?? 0, Math.floor(clocks.addedAt ?? 0))
}

/**
 * Lo que suma cambiar de edición o de obra; completar la que hay suma uno. Así una edición nueva (la que
 * el usuario pide al cambiar de idioma o de país) gana a la anterior aunque otro dispositivo la haya
 * completado varias veces sin saberlo (hasta 15).
 */
const EDITION_STEP = 16

/** Lo que se decide sobre un libro que ya existe lleva, como poco, la hora de su alta más esto. */
const USER_FLOOR = 2000

/**
 * La hora de una decisión. Lo automático llega como mucho hasta el alta más el segundo de `isWeak` más
 * `EDITION_STEP`; una decisión tiene que quedar por encima aunque se tome a los 5 ms del alta, o en un
 * dispositivo con el reloj atrasado. En los primeros 4 s, el tiempo desde el alta cuenta a la mitad a
 * partir de `USER_FLOOR` (creciente y sin salto: la última de dos decisiones sigue ganando); después, es
 * la hora tal cual. Sin alta (lecturas y ajustes) no cambia nada.
 */
function userTime(now: number, created: number): number {
  if (!created || now >= created + 2 * USER_FLOOR) return now
  return created + USER_FLOOR + Math.max(0, Math.floor((now - created) / 2))
}

/** Un número en [0, 1) que sale del contenido (FNV-1a). En pasos de 1/4096: exacto junto a una hora en ms. */
function fraction(text: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
  return (h & 4095) / 4096
}

/**
 * Cuando algo automático cambia un dato de la edición, todos los que nadie ha decidido reciben el mismo
 * reloj: el mayor de ellos más uno (más `EDITION_STEP` si cambia la edición o la obra), con una fracción
 * sacada del contenido. Al fundir gana un lado entero, también si los dos escribieron las mismas veces.
 * Devuelve ese reloj.
 */
function shareClock(before: Stored, value: Stored, old: Clocks, clocks: Clocks): number {
  // Sin edición no hay nada que mantener junto, y la fijada la eligió el usuario.
  if (!(before.editionId || value.editionId) || value.editionPinned) return 0
  const created = Math.floor(old.addedAt ?? 0)
  // También los vacíos: una edición sin páginas no se queda con las de la otra.
  const members = EDITION_DATA.filter((k) => value[markOf(k as ManualField)] !== true && isWeak(old[k] ?? 0, created))
  const step = before.editionId !== value.editionId || before.workId !== value.workId ? EDITION_STEP : 1
  // De la parte entera: las fracciones no se acumulan.
  const shared = Math.max(0, ...members.map((k) => Math.floor(old[k] ?? 0))) + step + fraction(stableJson(EDITION_DATA.map((k) => value[k] ?? null)))
  for (const k of members) clocks[k] = shared
  return shared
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
  if (before) {
    if (auto !== true) at = userTime(at, Math.floor(clocksOf(before).addedAt ?? 0))
    // Entera: los relojes de los datos de la edición llevan fracción, y la hora de un cambio no.
    at = Math.max(at, Math.floor(maxClock(before)) + 1)
  }
  const clocks = touchClocks(before, value as Stored, at)
  let updatedAt = at
  if (auto) {
    const old = before ? clocksOf(before) : {}
    // Los que cambian son los que han recibido `at` (mayor que todo lo anterior).
    const written = Object.keys(clocks).filter((k) => clocks[k] === at && (auto === true || auto.includes(k)))
    for (const k of written) clocks[k] = Math.floor(old[k] ?? 0) + 1
    // Con una lista (al fundir gemelos) lo demás lo decide el usuario: no se junta.
    if (auto === true && before && written.some((k) => EDITION_DATA.includes(k))) {
      // `updatedAt` nunca queda por debajo de un reloj, y sigue siendo entero.
      updatedAt = Math.max(at, Math.ceil(shareClock(before, value as Stored, old, clocks)))
    }
  }
  for (const k of chosen ?? []) clocks[k] = at
  const changed = !before || Object.keys(clocks).some((k) => clocks[k] !== clocksOf(before)[k])
  if (!changed) {
    // Nada cambió de verdad: se queda como estaba (también su `dirty`).
    return { ...value, clocks: before.clocks ?? clocksOf(before), updatedAt: before.updatedAt, dirty: before.dirty ?? 0 }
  }
  return { ...value, clocks, updatedAt, dirty: 1 }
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
