/**
 * Los fallos que encontró la revisión independiente del 23-12-2026, cada uno con
 * la prueba que lo reproducía (y que ahora tiene que pasar).
 */
import { describe, expect, it, vi } from 'vitest'
import type { Book } from '../lib/model'
import type { SyncRequest, SyncResponse } from './protocol'
import { activate, browserWindow, device, dirtyCount, fakeFetch, linkWithKey, live, runs, setCurrent, setupDevices, sync, TODAY, type Device } from './testing'

setupDevices()

const book = (title: string, extra: Partial<Book> = {}) => ({ title, authors: ['Autora'], source: 'manual' as const, ...extra })

describe('lo que la limpieza recorta al recibir no se extiende', () => {
  it('un libro con 12 autores: el otro dispositivo lo ve con 10, pero al cambiar la nota no se los quita a nadie', async () => {
    const movil = await device('movil')
    const authors = Array.from({ length: 12 }, (_, i) => `Autor ${i + 1}`)
    const b = await movil.repo.addBook({ title: 'Antología', authors, source: 'goodreads' }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect((await tableta.db.books.get(b.id))!.authors).toHaveLength(10)
    await tableta.repo.updateBook(b.id, { rating: 8 })
    await sync(tableta)
    await sync(movil)
    const there = (await movil.db.books.get(b.id))!
    expect(there.rating).toBe(8)
    expect(there.authors).toEqual(authors)
    // Y no se queda dando vueltas: nada pendiente en ninguno.
    await sync(tableta)
    expect(await dirtyCount(tableta)).toBe(0)
    expect(await dirtyCount(movil)).toBe(0)
  })
})

describe('libros gemelos fundidos a la vez en dos dispositivos', () => {
  async function twinsScenario() {
    const movil = await device('movil')
    const q = await movil.repo.addBook(book('Dune (Q)', { workId: 'OL1W' }), 'read', TODAY)
    await movil.db.books.update(q.id, { addedAt: '2026-06-01' })
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    return { movil, tableta, q }
  }

  const snapshot = async (dev: Device) => ({
    books: (await live(dev)).map((b) => b.id).sort(),
    readings: (await dev.db.readings.toArray())
      .filter((r) => !r.deleted)
      .map((r) => `${r.id}→${r.bookId}`)
      .sort(),
  })

  it('con la misma fecha de alta: los dos se quedan con el mismo libro (no desaparecen los dos)', async () => {
    const { movil, tableta, q } = await twinsScenario()
    // Cada uno da de alta otra edición de la misma obra (el mismo día) y su catálogo la funde con la que había.
    const p = await movil.repo.addBook(book('Dune (P, móvil)', { workId: 'OL1W' }), 'toRead', TODAY)
    await movil.db.books.update(p.id, { addedAt: '2026-06-01' })
    await movil.duplicates.mergeDuplicates((await movil.db.books.get(p.id))!)
    const r = await tableta.repo.addBook(book('Dune (R, tableta)', { workId: 'OL1W' }), 'toRead', TODAY)
    await tableta.db.books.update(r.id, { addedAt: '2026-06-01' })
    await tableta.duplicates.mergeDuplicates((await tableta.db.books.get(r.id))!)
    await sync(movil)
    await sync(tableta)
    await sync(movil)
    const a = await snapshot(movil)
    expect(a).toEqual(await snapshot(tableta))
    // Queda uno vivo (el de id menor entre los que empatan), con todas las lecturas.
    expect(a.books).toHaveLength(1)
    expect(a.books[0]).toBe([q.id, p.id, r.id].sort()[0])
    expect(a.readings.every((x) => x.endsWith(`→${a.books[0]}`))).toBe(true)
  })

  it('tres ediciones repartidas: las lecturas que se quedan colgando de un libro borrado pasan al que queda', async () => {
    const { movil, tableta, q } = await twinsScenario()
    // El móvil da de alta una más antigua (P) y la tableta una más nueva (R), cada una con su lectura.
    const p = await movil.repo.addBook(book('Dune (P)', { workId: 'OL1W' }), 'read', TODAY)
    await movil.db.books.update(p.id, { addedAt: '2026-01-01' })
    await movil.duplicates.mergeDuplicates((await movil.db.books.get(p.id))!) // se queda P, borra Q
    const r = await tableta.repo.addBook(book('Dune (R)', { workId: 'OL1W' }), 'read', TODAY)
    await tableta.db.books.update(r.id, { addedAt: '2026-12-01' })
    await tableta.duplicates.mergeDuplicates((await tableta.db.books.get(r.id))!) // se queda Q, borra R (su lectura va a Q)
    await sync(movil)
    await sync(tableta)
    await sync(movil)
    await sync(tableta)
    const a = await snapshot(movil)
    expect(a).toEqual(await snapshot(tableta))
    expect(a.books).toEqual([p.id])
    // Las tres lecturas (la de Q, la de P y la de R) siguen vivas, en P.
    expect(a.readings).toHaveLength(3)
    expect(a.readings.every((x) => x.endsWith(`→${p.id}`))).toBe(true)
    expect((await movil.db.books.get(q.id))!.deleted).toBe(1)
  })
})

describe('deshacer y sincronizar', () => {
  it('«Deshacer» vuelve atrás lo suyo y respeta lo que llegó de otro dispositivo mientras tanto', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Nada'), 'reading', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    // El móvil cambia la nota (con aviso de «Deshacer»)…
    const undo = await movil.repo.updateBook(b.id, { rating: 9 })
    // …mientras la tableta escribe unas notas, que llegan al móvil antes de deshacer.
    await tableta.repo.updateBook(b.id, { notes: 'Andrea llega a Barcelona' })
    await sync(tableta)
    await sync(movil)
    await movil.repo.restore(undo)
    expect((await movil.db.books.get(b.id))!).toMatchObject({ rating: 0, notes: 'Andrea llega a Barcelona' })
    await sync(movil)
    await sync(tableta)
    expect((await tableta.db.books.get(b.id))!).toMatchObject({ rating: 0, notes: 'Andrea llega a Barcelona' })
  })

  it('deshacer un cambio de estado devuelve las lecturas, pero no pisa el progreso que llegó después', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Nada'), 'reading', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    // El móvil lo marca como leído…
    const change = (await movil.repo.setStatus(b.id, 'read', TODAY))!
    // …y la tableta cambia las notas (otro campo, otro registro): deshacer no las toca.
    await tableta.repo.updateBook(b.id, { notes: 'Notas de la tableta' })
    await sync(tableta)
    await sync(movil)
    await movil.repo.restore(change.undo)
    const after = (await movil.db.books.get(b.id))!
    expect(after).toMatchObject({ status: 'reading', notes: 'Notas de la tableta' })
    const open = (await movil.db.readings.where('bookId').equals(b.id).toArray()).filter((r) => !r.deleted && r.result === 'ongoing')
    expect(open).toHaveLength(1)
  })

  it('sin la instantánea de después (copias antiguas del aviso), deshacer lo devuelve todo como antes', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Nada'), 'toRead', TODAY)
    const undo = await movil.repo.updateBook(b.id, { rating: 9 })
    await movil.repo.restore({ book: undo.book, readings: undo.readings })
    expect((await movil.db.books.get(b.id))!.rating).toBe(0)
  })
})

describe('el motor, en los bordes', () => {
  it('desvincular y borrar con una respuesta en camino: no vuelve a escribir libros ni deja su cursor', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Dune'), 'toRead', TODAY)
    const key = await activate(movil)
    const otro = await device('otro')
    await linkWithKey(otro, key)
    await otro.repo.addBook(book('Nuevo del otro'), 'toRead', TODAY)
    await sync(otro)
    let once = false
    movil.beforeSend = async (path) => {
      if (path !== '/api/sync' || once) return
      once = true
      // Mientras viaja la petición (que bajará «Nuevo del otro»), el usuario desvincula y borra los libros.
      await movil.engine.stopLinked(true)
    }
    await sync(movil)
    expect(await movil.db.books.count()).toBe(0)
    expect(await movil.state.loadSyncState()).toMatchObject({ linked: false, cursor: 0 })
  })

  it('si se acaban las vueltas (una bajada enorme), no da la sincronización por hecha: sigue después', async () => {
    const movil = await device('movil')
    await activate(movil)
    let cursor = 1000
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/sync' ? Response.json({ cursor: ++cursor, changes: [], more: true } satisfies SyncResponse) : fakeFetch(input, init),
    )
    const before = (await movil.state.loadSyncState()).lastSync
    await sync(movil)
    expect(movil.log.getSyncLog().some((l) => l.includes('vueltas sin acabar'))).toBe(true)
    expect((await movil.state.loadSyncState()).lastSync).toBe(before)
    expect(movil.state.getSyncStatus().phase).not.toBe('idle')
    // El cursor sí avanzó: la siguiente sigue desde ahí.
    expect((await movil.state.loadSyncState()).cursor).toBe(cursor)
  })

  it('un registro que el servidor no admite (badRequest) se aparta; lo demás sube y lo dice con cuántos', async () => {
    const movil = await device('movil')
    await activate(movil)
    for (let i = 0; i < 6; i++) await movil.repo.addBook(book(`Libro ${i}`), 'toRead', TODAY)
    const bad = await movil.repo.addBook(book('Este no'), 'toRead', TODAY)
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/sync' && (JSON.parse(String(init!.body)) as SyncRequest).changes.some((c) => c.id === bad.id))
        return Response.json({ error: 'badRequest' }, { status: 400 })
      return fakeFetch(input, init)
    })
    await sync(movil)
    expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'tooLarge', skipped: 1 })
    expect(await dirtyCount(movil)).toBe(1)
    expect((await movil.db.books.get(bad.id))!.dirty).toBe(1)
  })

  it('pedir sincronizar «aunque no se vea» con otra en marcha: la encadenada también sube con la pestaña oculta', async () => {
    const movil = await device('movil')
    await activate(movil)
    const win = browserWindow()
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let first = true
    movil.beforeSend = async (path) => {
      if (path === '/api/sync' && first) {
        first = false
        await gate
      }
    }
    setCurrent(movil)
    const running = movil.engine.syncNow({ force: true })
    await vi.waitFor(() => expect(first).toBe(false))
    const b = await movil.repo.addBook(book('Antes de irse'), 'toRead', TODAY)
    win.visibilityState = 'hidden'
    const before = runs(movil)
    const chained = movil.engine.syncNow({ allowHidden: true })
    release()
    await Promise.all([running, chained])
    expect(runs(movil)).toBe(before + 1)
    expect((await movil.db.books.get(b.id))!.dirty).toBe(0)
  })
})

describe('el estado guardado', () => {
  it('guardar con una condición que ya no se cumple no escribe nada', async () => {
    const movil = await device('movil')
    await movil.state.saveSyncState({ cursor: 5 })
    expect(await movil.state.saveSyncState({ cursor: 9 }, () => false)).toBeNull()
    expect((await movil.state.loadSyncState()).cursor).toBe(5)
    expect(await movil.state.saveSyncState({ cursor: 9 }, () => true)).toMatchObject({ cursor: 9 })
  })
})
