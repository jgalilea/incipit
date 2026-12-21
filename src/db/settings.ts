import { db } from './db'
import { stamp } from './repo'
import { applyAppearance } from '../lib/appearance'
import { DEFAULT_SETTINGS, SETTINGS_ID, type Settings } from '../lib/model'

export async function loadSettings(): Promise<Settings> {
  return { ...DEFAULT_SETTINGS, ...(await db.settings.get(SETTINGS_ID)) }
}

export async function saveSettings(patch: Partial<Omit<Settings, 'id' | 'updatedAt' | 'deleted'>>): Promise<Settings> {
  const next: Settings = { ...(await loadSettings()), ...patch, id: SETTINGS_ID, updatedAt: stamp(), deleted: 0 }
  await db.settings.put(next)
  applyAppearance(next.theme, next.accent)
  return next
}
