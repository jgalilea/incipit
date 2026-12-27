import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/db'
import { addBook, deleteBook, updateBook } from '../db/repo'
import { wipeDeviceData } from '../db/wipe'
import { automatic } from '../sync/clocks'
import { buildBackup, downloadBackup, importBackup } from './backup'
import {
  changedSince,
  lastExport,
  loadReminder,
  prepareReminder,
  recordExport,
  showReminder,
  snoozeReminder,
  type ReminderInput,
} from './reminder'

const DAY = 86_400_000
const NOW = Date.UTC(2026, 11, 27, 12)

beforeEach(async () => {
  await db.delete()
  await db.open()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const at = (ms: number) => vi.useFakeTimers({ now: ms, toFake: ['Date'] })
const book = (title = 'Dune') => addBook({ title, authors: ['Frank Herbert'], source: 'manual' }, 'toRead', '2015-01-01')

/** El navegador, lo justo para descargar un archivo; devuelve los nombres descargados. */
function downloads(fail = false) {
  const names: string[] = []
  vi.stubGlobal('document', {
    body: { append: () => undefined },
    createElement: () => {
      const a = {
        href: '',
        download: '',
        click: () => {
          if (fail) throw new Error('sin descarga')
          names.push(a.download)
        },
        remove: () => undefined,
      }
      return a
    },
  })
  return names
}

describe('cuándo sale el recordatorio', () => {
  const base: ReminderInput = { linked: false, books: 10, now: NOW, since: NOW - 30 * DAY, changed: true }

  it('sin sincronizar, con 10 libros, 30 días después de tenerlos aquí', () => {
    expect(showReminder(base)).toBe(true)
    expect(showReminder({ ...base, linked: true })).toBe(false)
    expect(showReminder({ ...base, linked: undefined })).toBe(false)
    expect(showReminder({ ...base, books: 9 })).toBe(false)
    expect(showReminder({ ...base, since: NOW - 30 * DAY + 1 })).toBe(false)
    expect(showReminder({ ...base, since: undefined })).toBe(false)
  })

  it('con una copia, 30 días desde ella y solo si algo ha cambiado', () => {
    const copied = { ...base, since: NOW - 300 * DAY, lastExport: NOW - 30 * DAY }
    expect(showReminder(copied)).toBe(true)
    expect(showReminder({ ...copied, changed: false })).toBe(false)
    expect(showReminder({ ...copied, lastExport: NOW - 29 * DAY })).toBe(false)
  })

  it('«Ahora no» lo calla 30 días', () => {
    expect(showReminder({ ...base, snoozed: NOW - 29 * DAY })).toBe(false)
    expect(showReminder({ ...base, snoozed: NOW - 30 * DAY })).toBe(true)
  })
})

describe('las fechas de este dispositivo', () => {
  it('cuenta desde que hay libros aquí, no desde el `addedAt` de los importados', async () => {
    await prepareReminder(false, NOW - 100 * DAY)
    expect((await loadReminder()).since).toBeUndefined()
    await book()
    await prepareReminder(true, NOW)
    await prepareReminder(true, NOW + 40 * DAY)
    expect((await loadReminder()).since).toBe(NOW)
  })

  it('con el reloj atrasado, las fechas del futuro pasan a ser de ahora', async () => {
    await recordExport(NOW + 400 * DAY)
    await snoozeReminder(NOW + 400 * DAY)
    await prepareReminder(true, NOW)
    expect(await loadReminder()).toMatchObject({ lastExport: NOW, snoozed: NOW, since: NOW })
  })

  it('un cambio o un borrado cuentan; lo que escribe una tarea automática, no', async () => {
    // `stamp()` no retrocede: horas posteriores a todo lo escrito antes en este archivo.
    const later = NOW + 1000 * DAY
    at(later - 10 * DAY)
    const b = await book()
    const other = await book('Nada')
    at(later)
    expect(await changedSince(later - DAY)).toBe(false)
    await db.books.put(automatic({ ...(await db.books.get(b.id))!, pages: 700, enrichedAt: 1, updatedAt: later }))
    expect((await db.books.get(b.id))!.updatedAt).toBeGreaterThan(later - DAY)
    expect(await changedSince(later - DAY)).toBe(false)
    await updateBook(b.id, { rating: 8 })
    expect(await changedSince(later - DAY)).toBe(true)
    const t = Date.now() + 1000
    at(t + 1000)
    expect(await changedSince(t)).toBe(false)
    await deleteBook(other.id)
    expect(await changedSince(t)).toBe(true)
  })

  it('cada copia en JSON se apunta; si falla, no', async () => {
    await book()
    downloads(true)
    await expect(downloadBackup()).rejects.toThrow('sin descarga')
    expect(await lastExport()).toBeUndefined()
    at(NOW)
    const names = downloads()
    await downloadBackup()
    expect(names).toEqual(['incipit-2026-12-27.json'])
    expect(await lastExport()).toBe(NOW)
  })

  it('restaurar en un dispositivo vacío cuenta como copia, con la fecha en que se hizo', async () => {
    at(NOW - 90 * DAY)
    await book()
    const file = JSON.stringify(await buildBackup())
    await db.delete()
    await db.open()
    at(NOW)
    await importBackup(file, '2026-12-27')
    expect(await lastExport()).toBe(NOW - 90 * DAY)
  })

  it('juntar una copia con libros que ya había no cuenta: lo de aquí puede no estar en ella', async () => {
    await book()
    const file = JSON.stringify(await buildBackup())
    await db.delete()
    await db.open()
    await book('Nada')
    await importBackup(file, '2026-12-27')
    expect(await lastExport()).toBeUndefined()
  })

  it('borrar los datos del dispositivo borra también las fechas', async () => {
    await book()
    await recordExport(NOW)
    await snoozeReminder(NOW)
    await prepareReminder(true, NOW)
    await wipeDeviceData()
    expect(await db.meta.count()).toBe(0)
    expect(await loadReminder()).toEqual({ lastExport: undefined, since: undefined, snoozed: undefined, changed: true })
  })
})
