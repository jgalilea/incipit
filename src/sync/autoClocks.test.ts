/** El reloj débil de las escrituras automáticas (src/sync/clocks.ts). */
import { describe, expect, it } from 'vitest'
import { automatic, AUTOMATIC, withClocks } from './clocks'

const before = { id: 'b', updatedAt: 5000, clocks: { title: 1000, pages: 4000 }, title: 'A', pages: 1 }

describe('relojes de lo automático', () => {
  it('el anterior más uno en lo que cambia; `updatedAt` nuevo, pendiente y sin guardar la marca', () => {
    const next = withClocks(before, automatic({ ...before, title: 'B', coverId: 3, updatedAt: 9000 }))
    expect(next.clocks).toEqual({ title: 1001, pages: 4000, coverId: 1 })
    expect(next.updatedAt).toBe(9000)
    expect(next.dirty).toBe(1)
    expect(AUTOMATIC in next).toBe(false)
  })

  it('solo los campos de la lista, si la hay', () => {
    const next = withClocks(before, automatic({ ...before, title: 'B', pages: 2, updatedAt: 9000 }, ['pages']))
    expect(next.clocks).toEqual({ title: 9000, pages: 4001 })
  })

  it('un registro sin relojes cuenta desde su `updatedAt`', () => {
    const old = { id: 'b', updatedAt: 5000, title: 'A', pages: 1 }
    const next = withClocks(old, automatic({ ...old, title: 'B', updatedAt: 9000 }))
    expect(next.clocks).toEqual({ title: 5001, pages: 5000 })
  })

  it('cada escritura da un `updatedAt` mayor, aunque el reloj del dispositivo vaya atrasado', () => {
    expect(withClocks(before, automatic({ ...before, title: 'B', updatedAt: 10 })).updatedAt).toBe(5001)
  })

  it('sin cambios, todo como estaba', () => {
    expect(withClocks({ ...before, dirty: 0 }, automatic({ ...before, updatedAt: 9000 }))).toMatchObject({ clocks: before.clocks, updatedAt: 5000, dirty: 0 })
  })
})
