import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { addBook } from './repo'
import { saveSyncState } from '../sync/state'
import { DEFAULT_SETTINGS } from '../lib/model'
import { wipeDeviceData } from './wipe'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('borrar los datos de este dispositivo', () => {
  it('sin sincronización: vacía todas las tablas', async () => {
    await addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', '2026-12-23')
    await db.settings.put({ ...DEFAULT_SETTINGS, accent: 'green', updatedAt: 1 })
    await db.works.put({ id: 'OL1W', title: 'Dune', authors: [], authorKeys: [], fetchedAt: 1 })
    await saveSyncState({ cursor: 3 })
    await wipeDeviceData()
    for (const table of db.tables) expect(await table.count(), table.name).toBe(0)
  })
})
