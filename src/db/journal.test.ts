import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { applyPending, writePending } from './journal'
import { addBook, getBook } from './repo'

/** localStorage mínimo en memoria (en Node no existe). */
const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: new Proxy(
    {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
    { ownKeys: () => [...store.keys()], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }) },
  ),
})

beforeEach(async () => {
  store.clear()
  await db.delete()
  await db.open()
})

describe('apuntes de lo que quedaba por guardar', () => {
  it('al volver a abrir la app se aplican y se borran', async () => {
    const b = await addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', '2026-12-23')
    writePending({ kind: 'notes', bookId: b.id, value: 'Notas a medio guardar' })
    writePending({ kind: 'notes', bookId: 'ya-no-existe', value: 'x' })
    expect(await applyPending()).toBe(1)
    expect((await getBook(b.id))!.notes).toBe('Notas a medio guardar')
    expect(store.size).toBe(0)
  })
})
