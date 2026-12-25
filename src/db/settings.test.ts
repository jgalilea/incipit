import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './db'
import { loadSettings, saveSettings } from './settings'

vi.mock('../lib/appearance', async (original) => ({ ...(await original<typeof import('../lib/appearance')>()), applyAppearance: () => undefined }))

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('ajustes', () => {
  it('dos cambios seguidos sin esperar al primero («Rojo» y «Oscuro») se guardan los dos', async () => {
    await Promise.all([saveSettings({ accent: 'red' }), saveSettings({ theme: 'dark' })])
    expect(await loadSettings()).toMatchObject({ accent: 'red', theme: 'dark' })
  })
})
