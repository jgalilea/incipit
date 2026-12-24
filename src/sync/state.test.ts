import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { getSyncStatus, limitResetTime, loadSyncState, nextLimitReset, resetSyncState, saveSyncState, setSyncStatus, subscribeSyncStatus } from './state'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

describe('estado de la sincronización', () => {
  it('guardar cambia solo lo que se pasa, y lo que se pasa sin valor se quita', async () => {
    expect(await loadSyncState()).toEqual({ linked: false, cursor: 0 })
    await saveSyncState({ linked: true, key: 'K', keyId: 'abc' })
    await saveSyncState({ cursor: 7 })
    expect(await loadSyncState()).toEqual({ linked: true, cursor: 7, key: 'K', keyId: 'abc' })
    await saveSyncState({ key: undefined, keyId: undefined })
    const s = await loadSyncState()
    expect(s).toEqual({ linked: true, cursor: 7 })
    expect('key' in s).toBe(false)
    expect(await resetSyncState({ lost: true })).toEqual({ linked: false, cursor: 0, lost: true })
    expect(await loadSyncState()).toEqual({ linked: false, cursor: 0, lost: true })
  })

  it('el estado en vivo solo avisa cuando cambia algo', () => {
    const fn = vi.fn()
    const off = subscribeSyncStatus(fn)
    setSyncStatus({ phase: 'syncing', progress: { sent: 0, total: 3, received: 0 } })
    setSyncStatus({ phase: 'syncing', progress: { sent: 0, total: 3, received: 0 } })
    expect(fn).toHaveBeenCalledTimes(1)
    setSyncStatus({ phase: 'syncing', progress: { sent: 1, total: 3, received: 0 } })
    setSyncStatus({ phase: 'idle', lastSync: 5 })
    expect(fn).toHaveBeenCalledTimes(3)
    expect(getSyncStatus()).toEqual({ phase: 'idle', lastSync: 5 })
    off()
    setSyncStatus({ phase: 'error', error: 'server' })
    expect(fn).toHaveBeenCalledTimes(3)
  })
})

describe('límites diarios (00:00 UTC)', () => {
  it('la próxima medianoche UTC, también a fin de mes y de año y justo a medianoche', () => {
    expect(nextLimitReset(Date.UTC(2026, 11, 23, 22, 30))).toBe(Date.UTC(2026, 11, 24))
    expect(nextLimitReset(Date.UTC(2026, 11, 31, 23, 59, 59))).toBe(Date.UTC(2027, 0, 1))
    expect(nextLimitReset(Date.UTC(2027, 1, 28, 12))).toBe(Date.UTC(2027, 2, 1))
    expect(nextLimitReset(Date.UTC(2026, 11, 24))).toBe(Date.UTC(2026, 11, 25))
  })

  it('la hora en que se reinicia, en la hora local', () => {
    const now = Date.UTC(2026, 11, 23, 12)
    const expected = new Date(Date.UTC(2026, 11, 24)).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
    expect(limitResetTime(now)).toBe(expected)
    expect(limitResetTime(now)).toMatch(/^\d\d:\d\d$/)
  })
})
