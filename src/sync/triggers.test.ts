/**
 * Cuándo se sincroniza (y cuándo no) y los casos límite de la subida y la
 * bajada, con el motor de verdad contra el Worker en memoria (./testing.ts).
 */
import { describe, expect, it, vi } from 'vitest'
import type { Book } from '../lib/model'
import type { SyncRequest, SyncResponse, WireRecord } from './protocol'
import { activate, browserWindow, device, dirtyCount, fakeFetch, linkWithKey, live, on, runs, setCurrent, setupDevices, start, sync, TODAY, type Device } from './testing'

setupDevices()

const book = (title: string) => ({ title, authors: ['Autora'], source: 'manual' as const })

/** Cuenta las subidas a /api/sync de un dispositivo (y lo que lleva cada una). */
function countSyncs(dev: Device): SyncRequest[] {
  const seen: SyncRequest[] = []
  dev.beforeSend = async (path, body) => void (path === '/api/sync' && seen.push(body as SyncRequest))
  return seen
}

/** Espera de verdad (IndexedDB simulado y los 2 s tras un cambio usan temporizadores reales). */
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('cuándo se sincroniza', () => {
  it('un cambio local se sube solo a los 2 s, y varios cambios seguidos viajan juntos', async () => {
    const movil = await device('movil')
    await activate(movil)
    browserWindow()
    await start(movil)
    const syncs = countSyncs(movil)
    await movil.repo.addBook(book('Uno'), 'toRead', TODAY)
    await movil.repo.addBook(book('Dos'), 'toRead', TODAY)
    await movil.repo.addBook(book('Tres'), 'toRead', TODAY)
    await wait(1500)
    expect(syncs).toHaveLength(0)
    await vi.waitFor(() => expect(syncs).toHaveLength(1), { timeout: 3000 })
    expect(syncs[0]!.changes.filter((c) => c.kind === 'book')).toHaveLength(3)
    await vi.waitFor(async () => expect(await dirtyCount(movil)).toBe(0))
  }, 15_000)

  it('al irse a otra app con un cambio sin subir, se sube ya (antes de que Android congele la pestaña)', async () => {
    const movil = await device('movil')
    await activate(movil)
    const win = browserWindow()
    await start(movil)
    const syncs = countSyncs(movil)
    await movil.repo.addBook(book('Uno'), 'toRead', TODAY)
    win.visibilityState = 'hidden'
    win.onDocument.visibilitychange!()
    await vi.waitFor(() => expect(syncs).toHaveLength(1), { timeout: 1000 })
    await vi.waitFor(async () => expect(await dirtyCount(movil)).toBe(0))
    // Sin cambios pendientes, irse a otra app no sincroniza.
    win.visibilityState = 'visible'
    await wait(2100)
    const before = syncs.length
    win.visibilityState = 'hidden'
    win.onDocument.visibilitychange!()
    await wait(200)
    expect(syncs).toHaveLength(before)
  }, 15_000)

  it('volver con «atrás» a la app guardada en la caché del navegador mira los cambios; recuperar la conexión, también', async () => {
    const movil = await device('movil')
    await activate(movil)
    const win = browserWindow()
    await start(movil)
    const syncs = countSyncs(movil)
    await wait(2100) // fuera del margen que evita repetir al volver
    win.onWindow.pageshow!(Object.assign(new Event('pageshow'), { persisted: false }))
    await wait(100)
    expect(syncs).toHaveLength(0) // una carga normal ya sincroniza al abrir
    win.onWindow.pageshow!(Object.assign(new Event('pageshow'), { persisted: true }))
    await vi.waitFor(() => expect(syncs).toHaveLength(1))
    await vi.waitFor(() => expect(movil.state.getSyncStatus().phase).toBe('idle'))
    win.onWindow.online!(new Event('online'))
    await vi.waitFor(() => expect(syncs).toHaveLength(2))
  }, 15_000)

  it('al abrir la app: sin activar, «Desactivada» y ninguna petición; desvinculada desde otro dispositivo, lo dice', async () => {
    const solo = await device('solo')
    const syncs = countSyncs(solo)
    browserWindow()
    setCurrent(solo)
    await solo.engine.initSync()
    expect(solo.state.getSyncStatus().phase).toBe('off')
    expect(syncs).toHaveLength(0)

    const otro = await device('otro')
    await otro.state.saveSyncState({ lost: true })
    browserWindow()
    setCurrent(otro)
    await otro.engine.initSync()
    expect(otro.state.getSyncStatus().phase).toBe('lost')
  })

  it('al abrir con la sesión pero sin datos locales (iOS borra las webs que no se usan): baja la biblioteca', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Dune'), 'reading', TODAY)
    const key = await activate(movil)
    const ipad = await device('ipad')
    await linkWithKey(ipad, key)
    expect(ipad.cookies.get('incipit_linked')).toBe('1')
    // iOS borra IndexedDB pero no las cookies: el iPad abre la app «nuevo», con su sesión.
    const cookies = ipad.cookies
    const wiped = await device('ipad-borrado')
    wiped.cookies = cookies
    browserWindow({ cookie: 'incipit_linked=1' })
    setCurrent(wiped)
    await wiped.engine.initSync()
    await vi.waitFor(async () => expect((await live(wiped)).map((b) => b.title)).toEqual(['Dune']))
    expect((await wiped.state.loadSyncState()).linked).toBe(true)
  })

  it('initSync dos veces no duplica los avisos', async () => {
    const movil = await device('movil')
    browserWindow()
    const added = vi.fn()
    vi.stubGlobal('addEventListener', added)
    setCurrent(movil)
    await movil.engine.initSync()
    const n = added.mock.calls.length
    expect(n).toBeGreaterThan(0)
    await movil.engine.initSync()
    expect(added.mock.calls.length).toBe(n)
  })

  it('una pestaña oculta no sincroniza (lo hace la que se ve); sus propios cambios y «Sincronizar ahora», sí', async () => {
    const movil = await device('movil')
    await activate(movil)
    const win = browserWindow()
    win.visibilityState = 'hidden'
    const syncs = countSyncs(movil)
    await on(movil, () => movil.engine.syncNow())
    expect(syncs).toHaveLength(0)
    await on(movil, () => movil.engine.syncNow({ allowHidden: true }))
    expect(syncs).toHaveLength(1)
    await on(movil, () => movil.engine.syncNow({ force: true }))
    expect(syncs).toHaveLength(2)
  })

  it('pedir sincronizar con otra en marcha encadena una sola más, que ve los cambios de después', async () => {
    const movil = await device('movil')
    await activate(movil)
    const syncs = countSyncs(movil)
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    movil.beforeSend = async (path, body) => {
      if (path !== '/api/sync') return
      syncs.push(body as SyncRequest)
      if (syncs.length === 1) await gate
    }
    setCurrent(movil)
    const first = movil.engine.syncNow()
    await vi.waitFor(() => expect(syncs).toHaveLength(1))
    const b = await movil.repo.addBook(book('Durante'), 'toRead', TODAY)
    const p2 = movil.engine.syncNow()
    const p3 = movil.engine.syncNow()
    const p4 = movil.engine.syncNow()
    expect(p3).toBe(p2)
    expect(p4).toBe(p2)
    const before = runs(movil)
    release()
    await Promise.all([first, p2])
    // Tres peticiones pedidas a la vez, una sola sincronización más.
    expect(runs(movil)).toBe(before + 1)
    // La que estaba en marcha recoge en otra vuelta lo cambiado mientras viajaba.
    expect(syncs.slice(1).flatMap((s) => s.changes.map((c) => c.id))).toContain(b.id)
    expect(await dirtyCount(movil)).toBe(0)
  })
})

describe('subida y bajada', () => {
  it('subir más de 150 registros va en varias vueltas de 150 como mucho y no se deja ninguno', async () => {
    const movil = await device('movil')
    // Registros pequeños (en 64 KB caben más de 150: manda el tope de registros), libros y lecturas mezclados.
    const now = Date.now()
    await movil.db.books.bulkPut(
      Array.from({ length: 200 }, (_, i) => ({ id: `b${i}`, title: `T${i}`, authors: [], status: 'toRead', source: 'manual', deleted: 0, updatedAt: now }) as unknown as Book),
    )
    await movil.db.readings.bulkPut(
      Array.from({ length: 300 }, (_, i) => ({ id: `r${i}`, bookId: `b${i % 200}`, start: null, end: null, result: 'finished' as const, progress: [], deleted: 0 as const, updatedAt: now })),
    )
    const syncs = countSyncs(movil)
    await activate(movil)
    expect(await dirtyCount(movil)).toBe(0)
    expect(syncs.length).toBeGreaterThanOrEqual(4)
    expect(Math.max(...syncs.map((s) => s.changes.length))).toBe(150)
    // Otro dispositivo recibe los 200 libros y las 300 lecturas.
    const otro = await device('otro')
    const key = (await movil.state.loadSyncState()).key!
    await linkWithKey(otro, key)
    expect(await otro.db.books.count()).toBe(200)
    expect(await otro.db.readings.count()).toBe(300)
  })

  it('si el servidor dice que el lote es demasiado grande, el cliente lo parte hasta que cabe', async () => {
    const movil = await device('movil')
    for (let i = 0; i < 12; i++) await movil.repo.addBook(book(`Libro ${i}`), 'toRead', TODAY)
    await activate(movil)
    for (let i = 0; i < 12; i++) await movil.repo.addBook(book(`Otro ${i}`), 'toRead', TODAY)
    const sizes: number[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/sync') {
        const n = (JSON.parse(String(init!.body)) as SyncRequest).changes.length
        sizes.push(n)
        if (n > 5) return Response.json({ error: 'tooLarge' }, { status: 413 })
      }
      return fakeFetch(input, init)
    })
    await sync(movil)
    expect(movil.state.getSyncStatus().phase).toBe('idle')
    expect(await dirtyCount(movil)).toBe(0)
    expect(sizes[0]).toBe(12)
    expect(sizes.filter((n) => n <= 5).reduce((a, b) => a + b, 0)).toBe(12)
  })

  it('lo que llega mal formado del servidor se ignora y lo demás se guarda', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Buena'), 'toRead', TODAY)
    const key = await activate(movil)
    const otro = await device('otro')
    await linkWithKey(otro, key)
    const good = (await live(otro))[0]!
    // Una respuesta con basura mezclada (de un proxy roto o de un servidor con datos viejos).
    const garbage = [
      { kind: 'book', id: 'x1', data: null },
      { kind: 'book', id: 'x2', data: 'texto' },
      { kind: 'book', id: 'x3', data: { id: 'otro-id', title: 'No cuadra', authors: [], updatedAt: 1, clocks: {} } },
      { kind: 'nada', id: 'x4', data: { id: 'x4' } },
      { kind: 'settings', id: 'x5', data: { id: 'x5', accent: 'red', updatedAt: 1 } },
      { kind: 'book', id: good.id, data: { ...good, title: 'Renombrada', updatedAt: Date.now() + 1000, clocks: { ...good.clocks, title: Date.now() + 1000 }, dirty: undefined } },
    ] as unknown as WireRecord[]
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await fakeFetch(input, init)
      if (String(input) !== '/api/sync') return res
      const body = (await res.json()) as SyncResponse
      return Response.json({ ...body, changes: [...body.changes, ...garbage] })
    })
    await sync(otro)
    expect(otro.state.getSyncStatus().phase).toBe('idle')
    expect((await live(otro)).map((b) => b.title)).toEqual(['Renombrada'])
    expect((await otro.db.settings.toArray()).every((s) => s.id !== 'x5')).toBe(true)
  })

  it('una respuesta del servidor que no tiene sentido no rompe nada: error y se reintenta', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Dune'), 'toRead', TODAY)
    await activate(movil)
    await movil.repo.updateBook(b.id, { rating: 8 })
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/sync' ? Response.json({ cursor: 'x' }) : fakeFetch(input, init),
    )
    await sync(movil)
    expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'server' })
    expect((await movil.db.books.get(b.id))!).toMatchObject({ rating: 8, dirty: 1 })
  })

  it('lo de aquí más nuevo que lo que llega sigue pendiente y se sube en la vuelta siguiente', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Dune'), 'reading', TODAY)
    const key = await activate(movil)
    const portatil = await device('portatil')
    await linkWithKey(portatil, key)
    // El portátil cambia las notas y sube.
    await portatil.repo.updateBook(b.id, { notes: 'Arrakis' })
    await sync(portatil)
    // El móvil cambia la nota mientras viaja su petición (que bajará las notas del portátil).
    let once = false
    movil.beforeSend = async (path) => {
      if (path !== '/api/sync' || once) return
      once = true
      await movil.repo.updateBook(b.id, { rating: 9 })
    }
    await sync(movil)
    const local = (await movil.db.books.get(b.id))!
    expect(local).toMatchObject({ notes: 'Arrakis', rating: 9 })
    expect(await dirtyCount(movil)).toBe(0)
    await sync(portatil)
    expect((await portatil.db.books.get(b.id))!).toMatchObject({ notes: 'Arrakis', rating: 9 })
  })

  it('el cursor avanza: la siguiente sincronización no vuelve a bajar lo ya recibido', async () => {
    const movil = await device('movil')
    for (let i = 0; i < 5; i++) await movil.repo.addBook(book(`Libro ${i}`), 'toRead', TODAY)
    const key = await activate(movil)
    const otro = await device('otro')
    await linkWithKey(otro, key)
    let received = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const res = await fakeFetch(input, init)
      if (String(input) !== '/api/sync') return res
      const body = (await res.json()) as SyncResponse
      received += body.changes.length
      return Response.json(body)
    })
    await sync(otro)
    expect(received).toBe(0)
  })
})

describe('esperas tras un error', () => {
  it('demasiadas peticiones: espera un minuto sin insistir y luego vuelve a probar', async () => {
    const movil = await device('movil')
    await activate(movil)
    let tooMany = true
    let calls = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== '/api/sync') return fakeFetch(input, init)
      calls++
      return tooMany ? Response.json({ error: 'tooMany' }, { status: 429 }) : fakeFetch(input, init)
    })
    const win = browserWindow()
    win.focused = true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    setCurrent(movil)
    await movil.engine.initSync()
    await vi.waitFor(() => expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'tooMany' }))
    const before = calls
    await vi.advanceTimersByTimeAsync(45_000)
    win.onWindow.focus!(new Event('focus'))
    await wait(50)
    expect(calls).toBe(before)
    tooMany = false
    await vi.advanceTimersByTimeAsync(30_000)
    await vi.waitFor(() => expect(movil.state.getSyncStatus().phase).toBe('idle'))
    expect(calls).toBe(before + 1)
  })

  it('si la base de datos local no responde, avisa con «blocked» a los 10 s en vez de quedarse esperando', async () => {
    const movil = await device('movil')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const p = movil.engine.local(new Promise(() => undefined), 'prueba')
    const caught = p.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(movil.engine.LOCAL_TIMEOUT - 1)
    let settled = false
    void caught.then(() => (settled = true))
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(2)
    expect(await caught).toMatchObject({ code: 'blocked' })
    // Lo que responde a tiempo pasa tal cual.
    expect(await movil.engine.local(Promise.resolve(7), 'prueba')).toBe(7)
  })
})

describe('aviso de lo recibido', () => {
  it('avisa cuando llegan registros de otro dispositivo (para completar los libros que lleguen sin completar), y solo entonces', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Dune'), 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    const heard = vi.fn()
    tableta.state.setReceivedListener(heard)
    await linkWithKey(tableta, key)
    expect(heard).toHaveBeenCalledTimes(1)
    // Nada nuevo: no avisa.
    await sync(tableta)
    expect(heard).toHaveBeenCalledTimes(1)
    // Lo que sube ella misma tampoco cuenta.
    await tableta.repo.addBook(book('Nada'), 'toRead', TODAY)
    await sync(tableta)
    expect(heard).toHaveBeenCalledTimes(1)
    // Un cambio del móvil, sí.
    await movil.repo.addBook(book('Otro'), 'toRead', TODAY)
    await sync(movil)
    await sync(tableta)
    expect(heard).toHaveBeenCalledTimes(2)
  })
})
