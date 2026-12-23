import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './db'
import { addBook } from './repo'
import { saveSyncState } from '../sync/state'
import { DEFAULT_SETTINGS } from '../lib/model'
import { wipeDeviceData } from './wipe'
import { activate, device, linkWithKey, on, setupDevices, sync, titles, TODAY } from '../sync/testing'

setupDevices()

beforeEach(async () => {
  await db.delete()
  await db.open()
})

/** localStorage y la caché del navegador, simulados (en Node no existen). */
function browserStorage() {
  const store = new Map<string, string>([
    ['incipit.appearance', '{"accent":"green"}'],
    ['incipit-sync-log', '[]'],
    ['otra-web', 'no se toca'],
  ])
  vi.stubGlobal('localStorage', {
    get length() {
      return store.size
    },
    key: (i: number) => [...store.keys()][i] ?? null,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
  // Object.keys(localStorage) en el navegador lista las claves guardadas.
  const ls = globalThis.localStorage as unknown as Record<string, unknown>
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: new Proxy(ls, {
      ownKeys: () => [...store.keys()],
      getOwnPropertyDescriptor: (_, k) => (store.has(String(k)) ? { configurable: true, enumerable: true, value: store.get(String(k)) } : undefined),
    }),
  })
  const deleted: string[] = []
  vi.stubGlobal('caches', { delete: async (name: string) => (deleted.push(name), true) })
  return { store, deleted }
}

describe('borrar los datos de este dispositivo', () => {
  it('sin sincronización: vacía todas las tablas, lo de Incipit en localStorage y las portadas guardadas', async () => {
    const { store, deleted } = browserStorage()
    await addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', '2026-12-23')
    await db.settings.put({ ...DEFAULT_SETTINGS, accent: 'green', updatedAt: 1 })
    await db.works.put({ id: 'OL1W', title: 'Dune', authors: [], authorKeys: [], fetchedAt: 1 })
    await saveSyncState({ cursor: 3 })
    await wipeDeviceData()
    for (const table of db.tables) expect(await table.count(), table.name).toBe(0)
    expect([...store.keys()]).toEqual(['otra-web'])
    expect(deleted.sort()).toEqual(['incipit-covers-l-v1', 'incipit-covers-v2'])
  })

  it('con la sincronización activa: desvincula antes, y el servidor y los otros dispositivos conservan todo', async () => {
    browserStorage()
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await on(tableta, () => tableta.wipe.wipeDeviceData())
    for (const table of tableta.db.tables) expect(await table.count(), table.name).toBe(0)
    expect((await on(movil, () => movil.actions.loadAccount())).devices).toHaveLength(1)
    await sync(movil)
    expect(await titles(movil)).toEqual(['Dune'])
    // Al volver a vincularla, recibe la biblioteca.
    await linkWithKey(tableta, key)
    expect(await titles(tableta)).toEqual(['Dune'])
  })

  it('con la sincronización activa y sin conexión: no borra nada (si no, la sesión lo volvería a vincular)', async () => {
    const { store } = browserStorage()
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await activate(movil)
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(on(movil, () => movil.wipe.wipeDeviceData())).rejects.toMatchObject({ code: 'network' })
    expect(await titles(movil)).toEqual(['Dune'])
    expect((await movil.state.loadSyncState()).linked).toBe(true)
    expect(store.has('incipit.appearance')).toBe(true)
  })
})
