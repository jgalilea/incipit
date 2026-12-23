/**
 * Ajustes → «Borrar los datos de este dispositivo» (decidido con el usuario el
 * 23-12-2026): deja la app como recién instalada en este dispositivo.
 *
 * Si la sincronización está activa, antes se desvincula: los datos del servidor
 * y los otros dispositivos no cambian (si no, los otros volverían a rellenarlo).
 * Desvincular necesita conexión; sin ella no se borra nada.
 */
import { db } from './db'
import { COVERS_CACHE, COVERS_L_CACHE } from '../catalog/coverCache'
import { loadSyncState } from '../sync/state'

/** Todo lo que guarda la app en localStorage empieza así (apariencia, vista de los estantes, registro…). */
const LOCAL_PREFIX = 'incipit'

export async function wipeDeviceData(): Promise<void> {
  const { local } = await import('../sync/engine')
  const state = await local(loadSyncState(), 'leer el estado')
  if (state.linked) {
    const { unlink } = await import('../sync/actions')
    await unlink(false)
  }
  await local(
    db.transaction('rw', db.tables, async () => {
      for (const table of db.tables) await table.clear()
    }),
    'borrar los datos',
  )
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(LOCAL_PREFIX)) localStorage.removeItem(k)
  } catch {
    // Sin localStorage: nada que borrar.
  }
  if (typeof caches !== 'undefined') await Promise.all([caches.delete(COVERS_CACHE), caches.delete(COVERS_L_CACHE)]).catch(() => undefined)
}
