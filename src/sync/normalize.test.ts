/**
 * Lo que se arregla tras recibir cambios (src/sync/normalize.ts): libros
 * repetidos, lecturas abiertas repetidas y el estado que no cuadra con las
 * lecturas. Los dos dispositivos tienen que acabar igual.
 */
import { describe, expect, it } from 'vitest'
import { activate, device, linkWithKey, live, setupDevices, sync, TODAY, type Device } from './testing'

setupDevices()

const snapshot = async (dev: Device) => ({
  books: (await live(dev)).map((b) => ({ id: b.id, title: b.title, status: b.status })).sort((a, b) => a.id.localeCompare(b.id)),
  readings: (await dev.db.readings.toArray())
    .filter((r) => !r.deleted)
    .map((r) => ({ id: r.id, bookId: r.bookId, result: r.result, progress: r.progress }))
    .sort((a, b) => a.id.localeCompare(b.id)),
})

describe('arreglos tras recibir cambios', () => {
  it('el mismo libro (misma obra) añadido en los dos dispositivos se funde en uno, con sus lecturas, y los dos acaban igual', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'search', workId: 'OL893415W' }, 'read', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await tableta.repo.addBook({ title: 'Dune (ed. de bolsillo)', authors: ['Frank Herbert'], source: 'search', workId: 'OL893415W' }, 'reading', TODAY)
    await linkWithKey(tableta, key)
    await sync(movil)
    await sync(tableta)
    const a = await snapshot(movil)
    const b = await snapshot(tableta)
    expect(a.books).toHaveLength(1)
    expect(a).toEqual(b)
    // Las dos lecturas (la terminada del móvil y la abierta de la tableta) siguen ahí; el libro está «Leyendo».
    expect(a.readings.map((r) => r.result).sort()).toEqual(['finished', 'ongoing'])
    expect(a.books[0]!.status).toBe('reading')
  })

  it('si el estado del libro no cuadra con sus lecturas (cambios cruzados), se deduce de ellas en los dos', async () => {
    const movil = await device('movil')
    const book = await movil.repo.addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'reading', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    // El móvil cambia solo el estado del libro (su lectura sigue abierta), como puede pasar al fundir dos dispositivos.
    await movil.db.books.update(book.id, { status: 'toRead' })
    await sync(movil)
    await sync(tableta)
    // La tableta recibe «Pendiente» con una lectura abierta: lo deja en «Leyendo» y lo sube.
    expect((await tableta.db.books.get(book.id))!.status).toBe('reading')
    await sync(movil)
    expect((await movil.db.books.get(book.id))!.status).toBe('reading')
    expect(await snapshot(movil)).toEqual(await snapshot(tableta))
  })

  it('dos lecturas abiertas del mismo libro juntan su progreso (el mayor de cada día) en la que empezó antes', async () => {
    const movil = await device('movil')
    const book = await movil.repo.addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    // Cada uno empieza a leerlo por su cuenta, en días distintos, y anota progreso.
    const now = Date.now()
    await movil.db.readings.put({ id: 'r-movil', bookId: book.id, start: '2026-12-01', end: null, result: 'ongoing', progress: [{ date: '2026-12-01', fraction: 0.1 }, { date: '2026-12-20', fraction: 0.3 }], deleted: 0, updatedAt: now })
    await movil.db.books.update(book.id, { status: 'reading' })
    await tableta.db.readings.put({ id: 'r-tableta', bookId: book.id, start: '2026-12-10', end: null, result: 'ongoing', progress: [{ date: '2026-12-20', fraction: 0.5 }, { date: '2026-12-21', fraction: 0.6 }], deleted: 0, updatedAt: now })
    await tableta.db.books.update(book.id, { status: 'reading' })
    await sync(movil)
    await sync(tableta)
    await sync(movil)
    const a = await snapshot(movil)
    expect(a).toEqual(await snapshot(tableta))
    expect(a.readings).toHaveLength(1)
    expect(a.readings[0]).toMatchObject({
      id: 'r-movil',
      result: 'ongoing',
      progress: [
        { date: '2026-12-01', fraction: 0.1 },
        { date: '2026-12-20', fraction: 0.5 },
        { date: '2026-12-21', fraction: 0.6 },
      ],
    })
  })
})
