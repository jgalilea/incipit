/**
 * Vincular un dispositivo vacío a una biblioteca de varias páginas: no sube nada ni cambia ningún estado.
 * Los libros llegan antes que sus lecturas y se revisaban con la bajada a medias (encontrado al medir, fase 5).
 * Hoy cada libro sube con sus lecturas (uploadOrder.test.ts), pero las cuentas subidas antes siguen así en el
 * servidor: aquí se suben primero los libros y después las lecturas, como hacía la versión anterior.
 */
import { describe, expect, it } from 'vitest'
import { activate, device, linkWithKey, live, restart, setupDevices, sync, TODAY, type Device } from './testing'

setupDevices()

const BOOKS = 510
const READING = 20

/** Una biblioteca de más de 500 registros, con libros «Leyendo» al principio (primera página). */
async function library(broken?: string) {
  const movil = await device('movil')
  const id = (i: number) => `b${String(i).padStart(4, '0')}`
  await movil.db.transaction('rw', movil.db.books, movil.db.readings, async () => {
    for (let i = 0; i < BOOKS; i++) await movil.repo.addBook({ id: id(i), title: `Libro ${i}`, authors: ['X'], source: 'manual' }, 'toRead', TODAY)
    for (let i = 0; i < READING; i++) await movil.db.books.update(id(i), { status: 'reading' })
  })
  // Un «Leyendo» sin ninguna lectura, ya antes de subir: viaja solo en la primera página.
  if (broken) await movil.db.books.update(broken, { status: 'reading' })
  const key = await activate(movil)
  for (let i = 0; i < READING; i++)
    await movil.db.readings.put({ id: `r${id(i)}`, bookId: id(i), start: TODAY, end: null, result: 'ongoing', progress: [], updatedAt: movil.repo.stamp(), deleted: 0 })
  await sync(movil)
  return { movil, key }
}

function spy(dev: Device, cutAt = 0) {
  const sent: number[] = []
  let calls = 0
  dev.beforeSend = async (path, body) => {
    if (path !== '/api/sync') return
    if (++calls === cutAt) throw new TypeError('sin red')
    sent.push((body as { changes: unknown[] }).changes.length)
  }
  return sent
}

const reading = async (d: Device) => (await live(d)).filter((b) => b.status === 'reading').length

describe('vincular un dispositivo vacío con varias páginas', () => {
  it('no sube nada ni cambia ningún estado', async () => {
    const { movil, key } = await library()
    const nuevo = await device('nuevo')
    const sent = spy(nuevo)
    await linkWithKey(nuevo, key)
    expect(sent.length).toBeGreaterThan(1)
    expect(sent.every((n) => n === 0)).toBe(true)
    expect(await reading(nuevo)).toBe(READING)
    await sync(movil)
    expect(await reading(movil)).toBe(READING)
  }, 30_000)

  it('cortada a la mitad y seguida tras reabrir la app: igual, y los libros se revisan al acabar', async () => {
    // La revisión de después tiene que arreglarlo, aunque su página llegara antes del corte.
    const { key } = await library('b0100')
    let nuevo = await device('nuevo')
    const sent = spy(nuevo, 2)
    await linkWithKey(nuevo, key)
    expect(sent).toEqual([0])
    expect(nuevo.state.getSyncStatus().phase).toBe('offline')
    expect((await live(nuevo)).length).toBe(500)

    nuevo = await restart(nuevo)
    const after = spy(nuevo)
    await sync(nuevo)
    // La única subida es la del estado arreglado.
    expect(after).toEqual([0, 1])
    expect((await nuevo.db.books.get('b0100'))!.status).toBe('toRead')
    expect(await reading(nuevo)).toBe(READING)
  }, 30_000)
})
