import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from './db'
import {
  addBook,
  deleteBook,
  editReadingDates,
  finishBook,
  getBook,
  liveReadings,
  newId,
  restore,
  setProgress,
  setStatus,
  updateBook,
} from './repo'
import { currentFraction } from '../lib/progress'

const TODAY = '2026-12-21'

beforeEach(async () => {
  await db.delete()
  await db.open()
})

const sombra = () =>
  addBook({ title: 'La sombra del viento', authors: ['Carlos Ruiz Zafón'], pages: 576, source: 'manual' }, 'toRead', TODAY)

describe('repositorio', () => {
  it('cada registro lleva UUID, updatedAt y marca de borrado', async () => {
    const b = await addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    expect(b.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(b.updatedAt).toBeGreaterThan(0)
    expect(b.deleted).toBe(0)
    expect(b.status).toBe('reading')
    const rs = await liveReadings(b.id)
    expect(rs).toHaveLength(1)
    expect(rs[0]).toMatchObject({ start: TODAY, end: null, deleted: 0 })
  })

  it('cambiar de estado y deshacer deja todo como estaba', async () => {
    const b = await sombra()
    await setStatus(b.id, 'reading', '2026-12-01')
    const change = (await setStatus(b.id, 'toRead', TODAY))!
    expect(change.message).toBe('Se descarta la lectura en curso')
    expect(await liveReadings(b.id)).toHaveLength(0)
    // La lectura descartada no se borra de verdad: se marca (para sincronizar).
    expect((await db.readings.where('bookId').equals(b.id).toArray())[0]!.deleted).toBe(1)

    await restore(change.undo)
    expect((await getBook(b.id))!.status).toBe('reading')
    expect(await liveReadings(b.id)).toHaveLength(1)
  })

  it('progreso y «Lo terminé»', async () => {
    const b = await sombra()
    await setStatus(b.id, 'reading', '2026-12-10')
    await setProgress(b.id, 288 / 576, '2026-12-15')
    expect(currentFraction((await liveReadings(b.id))[0])).toBe(0.5)
    const c = (await finishBook(b.id, TODAY))!
    expect(c.message).toBe('Terminado hoy, en 12 días')
    const [r] = await liveReadings(b.id)
    expect(r).toMatchObject({ end: TODAY, result: 'finished' })
    expect(r!.progress.at(-1)).toEqual({ date: TODAY, fraction: 1 })
    expect((await getBook(b.id))!.status).toBe('read')
    await restore(c.undo)
    expect((await getBook(b.id))!.status).toBe('reading')
    expect(currentFraction((await liveReadings(b.id))[0])).toBe(0.5)
  })

  it('editar fechas valida y deduce el estado', async () => {
    const b = await sombra()
    await setStatus(b.id, 'reading', '2026-12-10')
    const [r] = await liveReadings(b.id)
    expect(await editReadingDates(b.id, r!.id, { end: '2026-12-01' }, TODAY)).toEqual({ error: 'endBeforeStart' })
    const c = await editReadingDates(b.id, r!.id, { end: '2026-12-20' }, TODAY)
    expect('message' in c && c.message).toBe('Fechas actualizadas')
    expect((await getBook(b.id))!.status).toBe('read')
  })

  it('puntuación limitada a 0-10 y borrar con deshacer', async () => {
    const b = await sombra()
    await updateBook(b.id, { rating: 12 })
    expect((await getBook(b.id))!.rating).toBe(10)
    const c = await deleteBook(b.id)
    expect(await getBook(b.id)).toBeUndefined()
    await restore(c.undo)
    expect((await getBook(b.id))!.title).toBe('La sombra del viento')
  })
})

describe('identificadores', () => {
  it('sin crypto.randomUUID (página no segura) se generan igual, con formato UUID v4', async () => {
    const real = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: (a: Uint8Array<ArrayBuffer>) => real.getRandomValues(a) })
    try {
      const ids = new Set(Array.from({ length: 50 }, newId))
      expect(ids.size).toBe(50)
      for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      const b = await addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'toRead', TODAY)
      expect((await getBook(b.id))!.title).toBe('Nada')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('escrituras a la vez (usuario y tareas en segundo plano)', () => {
  it('editar el libro mientras el enriquecimiento escribe no pierde ninguno de los dos cambios', async () => {
    const b = await addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'read', TODAY)
    // Lo que hace el enriquecimiento: releer dentro de una transacción y escribir sus campos.
    const background = (i: number) =>
      db.transaction('rw', db.books, async () => {
        const cur = (await db.books.get(b.id))!
        await db.books.put({ ...cur, countries: [`País ${i}`] })
      })
    await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? updateBook(b.id, { rating: (i % 10) + 1 }) : background(i))))
    const after = (await getBook(b.id))!
    expect(after.rating).toBe(10) // la última edición del usuario (i = 19)
    expect(after.countries).toEqual(['País 18']) // la última del segundo plano
  })

  it('cambiar el estado conserva lo que escribieron mientras tanto', async () => {
    const b = await addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'toRead', TODAY)
    await Promise.all([
      setStatus(b.id, 'reading', TODAY),
      db.transaction('rw', db.books, async () => {
        const cur = (await db.books.get(b.id))!
        await db.books.put({ ...cur, series: 'Sin saga', seriesSource: 'wikidata' })
      }),
    ])
    const after = (await getBook(b.id))!
    expect(after.status).toBe('reading')
    expect(after.series).toBe('Sin saga')
  })
})
