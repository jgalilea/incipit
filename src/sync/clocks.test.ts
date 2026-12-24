import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/db'
import { addBook, setStatus, updateBook } from '../db/repo'
import { DEFAULT_SETTINGS, type Book } from '../lib/model'
import { FROM_SYNC } from './clocks'

const TODAY = '2026-12-23'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const dune = () => addBook({ title: 'Dune', authors: ['Frank Herbert'], pages: 604, source: 'manual' }, 'toRead', TODAY)

describe('relojes por campo en cada escritura local', () => {
  it('un libro nuevo lleva reloj en todos sus campos y queda pendiente de subir', async () => {
    const b = await dune()
    const saved = (await db.books.get(b.id))!
    expect(saved.dirty).toBe(1)
    expect(Object.keys(saved.clocks!).sort()).toEqual(
      expect.arrayContaining(['title', 'authors', 'pages', 'status', 'rating', 'notes', 'deleted', 'addedAt']),
    )
    expect(saved.clocks!.title).toBeLessThanOrEqual(saved.updatedAt)
  })

  it('al cambiar un campo, solo ese campo toma la hora nueva', async () => {
    const b = await dune()
    const before = (await db.books.get(b.id))!
    await updateBook(b.id, { rating: 9 })
    const after = (await db.books.get(b.id))!
    expect(after.clocks!.rating).toBeGreaterThan(before.clocks!.rating!)
    expect(after.clocks!.title).toBe(before.clocks!.title)
    expect(after.clocks!.notes).toBe(before.clocks!.notes)
    expect(after.updatedAt).toBe(after.clocks!.rating)
  })

  it('las lecturas y los ajustes también llevan relojes', async () => {
    const b = await dune()
    await setStatus(b.id, 'reading', TODAY)
    const [r] = await db.readings.where('bookId').equals(b.id).toArray()
    expect(r!.dirty).toBe(1)
    expect(r!.clocks!.start).toBeGreaterThan(0)
    await db.settings.put({ ...DEFAULT_SETTINGS, accent: 'green', updatedAt: Date.now() })
    const s = (await db.settings.toArray())[0]!
    expect(s.dirty).toBe(1)
    expect(s.clocks!.accent).toBeGreaterThan(0)
  })

  it('una escritura que no cambia nada no toca los relojes ni vuelve a marcarlo pendiente', async () => {
    const b = await dune()
    const saved = (await db.books.get(b.id))!
    // Como si ya se hubiera subido.
    await db.books.put({ ...saved, dirty: 0, [FROM_SYNC]: true } as Book)
    await db.books.put({ ...saved, updatedAt: saved.updatedAt + 1000 })
    const again = (await db.books.get(b.id))!
    expect(again.dirty).toBe(0)
    expect(again.clocks).toEqual(saved.clocks)
    expect(again.updatedAt).toBe(saved.updatedAt)
  })

  it('lo que escribe la sincronización se guarda tal cual y sin la marca', async () => {
    const b = await dune()
    const saved = (await db.books.get(b.id))!
    const remote = { ...saved, rating: 7, clocks: { ...saved.clocks, rating: 5 }, updatedAt: 5, dirty: 0 as const }
    await db.books.put({ ...remote, [FROM_SYNC]: true } as Book)
    const got = (await db.books.get(b.id))!
    expect(got).toEqual(remote)
    expect(FROM_SYNC in got).toBe(false)
  })

  it('un cambio local gana aunque otro dispositivo tenga el reloj adelantado', async () => {
    const b = await dune()
    const saved = (await db.books.get(b.id))!
    // Llega del servidor un cambio de la nota hecho en un dispositivo con la hora una hora por delante.
    const future = Date.now() + 3_600_000
    await db.books.put({ ...saved, rating: 4, clocks: { ...saved.clocks, rating: future }, updatedAt: future, dirty: 0, [FROM_SYNC]: true } as Book)
    await updateBook(b.id, { rating: 8 })
    const got = (await db.books.get(b.id))!
    expect(got.rating).toBe(8)
    expect(got.clocks!.rating).toBeGreaterThan(future)
    expect(got.dirty).toBe(1)
  })

  it('quitar un campo también cambia su reloj', async () => {
    const b = await addBook({ title: 'Dune', authors: ['Frank Herbert'], series: 'Dune', source: 'manual' }, 'toRead', TODAY)
    const before = (await db.books.get(b.id))!
    await updateBook(b.id, { series: undefined })
    const after = (await db.books.get(b.id))!
    expect(after.series).toBeUndefined()
    expect(after.clocks!.series).toBeGreaterThan(before.clocks!.series!)
  })

  it('también con Table.update y bulkPut', async () => {
    const b = await dune()
    const before = (await db.books.get(b.id))!
    await db.books.update(b.id, { notes: 'Releer' })
    const viaUpdate = (await db.books.get(b.id))!
    expect(viaUpdate.clocks!.notes).toBeGreaterThan(before.clocks!.notes!)
    const c = await addBook({ title: 'Hyperion', authors: ['Dan Simmons'], source: 'manual' }, 'toRead', TODAY)
    const both = await db.books.bulkGet([b.id, c.id])
    await db.books.bulkPut(both.map((x) => ({ ...x!, rating: 6, dirty: 0 as const, [FROM_SYNC]: true }) as Book))
    await db.books.bulkPut(both.map((x) => ({ ...x!, rating: 10 })))
    const after = await db.books.bulkGet([b.id, c.id])
    expect(after.map((x) => x!.dirty)).toEqual([1, 1])
    expect(after.every((x) => x!.clocks!.rating! > x!.clocks!.title!)).toBe(true)
  })

  it('los pendientes se pueden consultar por el índice', async () => {
    await dune()
    await dune()
    expect(await db.books.where('dirty').equals(1).count()).toBe(2)
  })
})
