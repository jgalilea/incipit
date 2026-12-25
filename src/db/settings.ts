import { db } from './db'
import { stamp } from './repo'
import { applyAppearance } from '../lib/appearance'
import { DEFAULT_SETTINGS, SETTINGS_ID, type Settings } from '../lib/model'

export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await db.settings.get(SETTINGS_ID)) }
}

export async function saveSettings(patch: Partial<Omit<Settings, 'id' | 'updatedAt' | 'deleted'>>): Promise<Settings> {
  // Leer y escribir en la misma transacción: de dos cambios seguidos no se pierde ninguno. Se guarda
  // solo lo elegido: los valores de siempre, guardados con la hora de ahora, pisarían al sincronizar lo
  // elegido en otro dispositivo.
  const next = await db.transaction('rw', db.settings, async () => {
    const row = { ...(await db.settings.get(SETTINGS_ID)), ...patch, id: SETTINGS_ID, updatedAt: stamp(), deleted: 0 as const }
    await db.settings.put(row as Settings)
    return { ...DEFAULT_SETTINGS, ...row }
  })
  applyAppearance(next.theme, next.accent)
  return next
}
