/**
 * Sin espacio en la cuenta o en el servidor (fase 5): se deja de subir, pero se sigue bajando; lo de aquí
 * queda pendiente y el error, a la vista.
 */
import { describe, expect, it, vi } from 'vitest'
import { activate, browserWindow, device, dirtyCount, fakeFetch, linkWithKey, on, restart, setCurrent, setupDevices, start, sync, titles, TODAY, workerEnv, type Device } from './testing'

setupDevices()

const add = (d: Device, title: string) => d.repo.addBook({ title, authors: ['X'], source: 'manual' }, 'toRead', TODAY)
const run = (sql: string) => (workerEnv() as { DB: { prepare(s: string): { run(): Promise<unknown> } } }).DB.prepare(sql).run()

/** Dos dispositivos; la cuenta, llena; en cada uno, algo que no cabe (tableta) y algo que ya subió (móvil). */
async function fill() {
  const movil = await device('movil')
  await add(movil, 'Dune')
  const key = await activate(movil)
  const tableta = await device('tableta')
  await linkWithKey(tableta, key)
  await add(movil, 'Nada')
  await sync(movil)
  await run('UPDATE users SET bytes = 30000000')
  await add(tableta, 'No cabe')
  return { movil, tableta }
}

/** Cuenta las subidas con y sin cambios de lo que venga. */
function spy(dev: Device) {
  const sent: number[] = []
  dev.beforeSend = async (path, body) => {
    if (path === '/api/sync') sent.push((body as { changes: unknown[] }).changes.length)
  }
  return sent
}

describe('cuenta llena', () => {
  it('baja lo de los demás, deja lo suyo pendiente y enseña el error', async () => {
    const { tableta } = await fill()
    const sent = spy(tableta)
    const before = (await tableta.state.loadSyncState()).lastSync
    await sync(tableta)
    expect(await titles(tableta)).toEqual(['Dune', 'Nada', 'No cabe'])
    expect(await dirtyCount(tableta)).toBe(1)
    expect(tableta.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'quota', lastSync: before })
    expect((await tableta.state.loadSyncState()).lastSync).toBe(before)
    expect(sent).toEqual([1, 0])
  })

  it('los avisos automáticos bajan sin volver a subir; a mano y al abrir, se prueba otra vez', async () => {
    const { movil, tableta } = await fill()
    const sent = spy(tableta)
    await sync(tableta)
    // La cuenta sigue llena para lo que crezca: el móvil solo encoge (borrar siempre se puede).
    await run('UPDATE users SET bytes = 0')
    await add(movil, 'La colmena')
    await sync(movil)
    await run('UPDATE users SET bytes = 30000000')
    sent.length = 0
    await sync(tableta)
    expect(sent).toEqual([0])
    expect(await titles(tableta)).toContain('La colmena')
    expect(await dirtyCount(tableta)).toBe(1)
    expect(tableta.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'quota' })

    sent.length = 0
    await on(tableta, () => tableta.engine.syncNow({ force: true }))
    expect(sent).toEqual([1, 0])

    const again = await restart(tableta)
    const sentAgain = spy(again)
    await on(again, () => again.engine.syncNow())
    expect(sentAgain).toEqual([1, 0])

    // Con sitio, a mano, sube y queda al día.
    await run('UPDATE users SET bytes = 0')
    await on(again, () => again.engine.syncNow({ force: true }))
    expect(await dirtyCount(again)).toBe(0)
    expect(again.state.getSyncStatus().phase).toBe('idle')
  })

  it('al volver a la app y tras un cambio, baja; no sube', async () => {
    const { tableta } = await fill()
    const sent = spy(tableta)
    const win = browserWindow()
    await start(tableta)
    expect(tableta.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'quota' })
    sent.length = 0
    setCurrent(tableta)
    await new Promise((r) => setTimeout(r, 2_100))
    win.onWindow.focus!(new Event('focus'))
    await vi.waitFor(() => expect(sent).toEqual([0]))
    await add(tableta, 'Otro')
    await vi.waitFor(() => expect(sent).toEqual([0, 0]), { timeout: 4_000 })
    expect(tableta.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'quota' })
    expect(await dirtyCount(tableta)).toBe(2)
  }, 15_000)

  it('servidor lleno: igual, y si tampoco deja bajar, no reintenta solo', async () => {
    const { tableta } = await fill()
    await run('UPDATE users SET bytes = 0')
    let reads = true
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const full = String(input) === '/api/sync' && (!reads || (JSON.parse(init!.body as string) as { changes: unknown[] }).changes.length)
      return full ? new Response('{"error":"serverFull"}', { status: 507 }) : fakeFetch(input, init)
    })
    await sync(tableta)
    expect(await titles(tableta)).toEqual(['Dune', 'Nada', 'No cabe'])
    expect(tableta.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'serverFull' })
    reads = false
    await sync(tableta)
    expect(tableta.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'serverFull' })
    expect(await dirtyCount(tableta)).toBe(1)
  })
})
