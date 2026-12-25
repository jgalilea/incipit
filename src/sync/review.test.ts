/**
 * Los fallos que encontró la revisión independiente del 23-12-2026, cada uno con
 * la prueba que lo reproducía (y que ahora tiene que pasar).
 */
import { describe, expect, it, vi } from 'vitest'
import type { Book } from '../lib/model'
import type { SyncRequest, SyncResponse, WireRecord } from './protocol'
import { activate, browserWindow, device, dirtyCount, fakeFetch, linkWithKey, live, runs, setCurrent, setupDevices, sync, TODAY, type Device } from './testing'

setupDevices()

const book = (title: string, extra: Partial<Book> = {}) => ({ title, authors: ['Autora'], source: 'manual' as const, ...extra })

describe('lo que llega de otro dispositivo llega tal cual (segunda revisión, 24-12-2026)', () => {
  /** Dos dispositivos con el mismo libro ya sincronizado; cuenta las peticiones de la tableta. */
  async function both(extra: Partial<Book> = {}) {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Nada', extra), 'reading', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    let requests = 0
    tableta.beforeSend = async (path) => void (path === '/api/sync' && requests++)
    return { movil, tableta, b, requests: () => requests }
  }

  it('una nota con un salto de línea al final llega entera, sin dar vueltas (antes la tableta no la recibía nunca y pedía sin fin)', async () => {
    const { movil, tableta, b, requests } = await both()
    await movil.repo.updateBook(b.id, { notes: 'Andrea llega a Barcelona.\n' })
    await sync(movil)
    await sync(tableta)
    expect((await tableta.db.books.get(b.id))!.notes).toBe('Andrea llega a Barcelona.\n')
    expect(requests()).toBe(1)
    expect(await dirtyCount(tableta)).toBe(0)
    // Y lo que escriba después la tableta no pisa la nota del móvil.
    await tableta.repo.updateBook(b.id, { rating: 7 })
    await sync(tableta)
    await sync(movil)
    expect((await movil.db.books.get(b.id))!).toMatchObject({ notes: 'Andrea llega a Barcelona.\n', rating: 7 })
  })

  it('igual con un ISBN con guiones, una revisión en «no», doce autores o una editorial con espacios', async () => {
    const { movil, tableta, b, requests } = await both()
    const authors = Array.from({ length: 12 }, (_, i) => `Autor ${i + 1}`)
    await movil.repo.updateBook(b.id, { isbn: '978-84-233-4251-8', match: { state: 'matched', reviewed: false }, authors, publisher: 'Destino ' })
    await sync(movil)
    await sync(tableta)
    expect((await tableta.db.books.get(b.id))!).toMatchObject({ isbn: '978-84-233-4251-8', match: { state: 'matched', reviewed: false }, authors, publisher: 'Destino ' })
    expect(requests()).toBe(1)
    expect(await dirtyCount(tableta)).toBe(0)
  })

  it('lo que escribe la app sale igual de la limpieza de la sincronización (libros y lecturas de todo tipo)', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(
      book('  Título con espacios  ', {
        authors: Array.from({ length: 15 }, (_, i) => ` Autor ${i} `),
        series: 'Saga ',
        seriesIndex: '1.5',
        isbn: '978 84 233 4251 8',
        publisher: '',
        pages: 1200,
        notes: '\n  línea con sangría\n\n',
        imported: { review: ' reseña ', privateNotes: '' },
        goodreadsIds: ['1', '2'],
        countries: Array.from({ length: 12 }, (_, i) => `País ${i}`),
        match: { state: 'matched', reviewed: false, attempts: 2, sourceTitle: ' Nada (Goodreads) ' },
        isComic: false,
        dataReviewed: false,
        seriesSource: 'manual',
        editionPinned: true,
        language: 'original',
        genres: { ids: ['scifi', 'fantasy'], source: 'manual' },
      }),
      'read',
      TODAY,
    )
    await movil.repo.updateBook(b.id, { notes: 'otra nota ', rating: 9 })
    await movil.db.readings.put({ id: 'r-rara', bookId: b.id, start: '2026-12-20', end: '2026-12-01', result: 'finished', progress: [{ date: '2026-12-02', fraction: 0.5 }], deleted: 0, updatedAt: Date.now() })
    const rows = [
      ...(await movil.db.books.toArray()).map((r) => ['book', r] as const),
      ...(await movil.db.readings.toArray()).map((r) => ['reading', r] as const),
    ]
    for (const [kind, row] of rows) {
      const { dirty: _d, ...data } = row as unknown as Record<string, unknown>
      const clean = movil.engine.sanitizeIncoming({ kind, id: data.id as string, data } as unknown as WireRecord)
      expect(clean, `${kind} ${String(data.id)}`).toEqual(data)
    }
  })

  it('freno: si lo subido vuelve igual de pendiente vuelta tras vuelta, para y espera (no pide sin fin)', async () => {
    const { movil, b } = await both()
    await movil.repo.updateBook(b.id, { rating: 8 })
    const mine = (await movil.db.books.get(b.id))!
    // Un servidor que siempre devuelve el libro con algo distinto y más viejo: aquí gana lo local y sigue pendiente.
    let calls = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== '/api/sync') return fakeFetch(input, init)
      calls++
      const old = { ...mine, dirty: undefined, rating: 1, clocks: { ...mine.clocks, rating: 1 }, updatedAt: 1 }
      return Response.json({ cursor: 1000 + calls, changes: [{ kind: 'book', id: b.id, data: old }], more: false })
    })
    await sync(movil)
    expect(calls).toBe(3)
    expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'server' })
    expect(movil.log.getSyncLog().some((l) => l.includes('no avanza'))).toBe(true)
    expect((await movil.db.books.get(b.id))!.rating).toBe(8)
  })

  it('un 4xx sin JSON (un proxy, un cortafuegos) no aparta registros de uno en uno: espera', async () => {
    const movil = await device('movil')
    for (let i = 0; i < 31; i++) await movil.repo.addBook(book(`Libro ${i}`), 'toRead', TODAY)
    await activate(movil)
    for (let i = 0; i < 31; i++) await movil.repo.addBook(book(`Otro ${i}`), 'toRead', TODAY)
    let calls = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== '/api/sync') return fakeFetch(input, init)
      calls++
      return new Response('<html>403 Forbidden</html>', { status: 403 })
    })
    await sync(movil)
    // Se parte por si fuera la CPU (hasta 10 registros) y se rinde: un puñado de peticiones, no una por registro.
    expect(calls).toBeLessThanOrEqual(4)
    expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'server' })
    expect(await dirtyCount(movil)).toBe(31)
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

describe('deshacer con escrituras a la vez (segunda revisión)', () => {
  it('lo que se escribe a la vez que el cambio (completar el libro, la sincronización) no se lo lleva «Deshacer»', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook(book('Nada'), 'reading', TODAY)
    // El cambio de estado y, a la vez, otra escritura sobre el libro (sin esperar a la primera).
    const [change] = await Promise.all([movil.repo.setStatus(b.id, 'read', TODAY), movil.db.books.update(b.id, { countries: ['España'] })])
    await movil.repo.restore(change!.undo)
    const after = (await movil.db.books.get(b.id))!
    expect(after.status).toBe('reading')
    expect(after.countries).toEqual(['España'])
  })
})
