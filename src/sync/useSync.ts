/** Estado de la sincronización para la interfaz (en vivo). */
import { useLiveQuery } from 'dexie-react-hooks'
import { useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { getSyncStatus, loadSyncState, subscribeSyncStatus, type SyncState, type SyncStatus } from './state'

/** Lo que está haciendo el motor ahora (sincronizando, sin conexión…). */
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncStatus)
}

/** El estado guardado (vinculado, clave conocida…); `undefined` mientras carga. */
export function useSyncState(): SyncState | undefined {
  return useLiveQuery(() => loadSyncState(), [])
}

/** Cambios de este dispositivo pendientes de subir. */
export function usePendingCount(enabled: boolean): number {
  return (
    useLiveQuery(
      async () =>
        enabled
          ? (await db.books.where('dirty').equals(1).count()) +
            (await db.readings.where('dirty').equals(1).count()) +
            (await db.settings.where('dirty').equals(1).count())
          : 0,
      [enabled],
    ) ?? 0
  )
}
