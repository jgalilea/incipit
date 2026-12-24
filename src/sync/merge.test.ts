import { describe, expect, it } from 'vitest'
import { canonical, clocksOf, mergeRecords, sameRecord, touchClocks, type SyncRecord } from './merge'

const rec = (fields: Record<string, unknown>, clocks?: Record<string, number>, updatedAt = 1): SyncRecord => ({
  id: 'b1',
  updatedAt,
  ...(clocks ? { clocks } : {}),
  ...fields,
})

describe('fusión por campo', () => {
  it('gana el último cambio de cada campo: se conservan los dos cambios', () => {
    // Móvil: cambia la nota a las 10. Ordenador: cambia las notas a las 11.
    const base = { rating: 6, notes: '', title: 'Dune' }
    const movil = rec({ ...base, rating: 9 }, { rating: 10, notes: 1, title: 1 }, 10)
    const ordenador = rec({ ...base, notes: 'Releer' }, { rating: 1, notes: 11, title: 1 }, 11)
    const m = mergeRecords(movil, ordenador)
    expect(m).toMatchObject({ rating: 9, notes: 'Releer', title: 'Dune', updatedAt: 11 })
    expect(m.clocks).toEqual({ rating: 10, notes: 11, title: 1 })
  })

  it('es simétrica e idempotente', () => {
    const a = rec({ rating: 9, notes: 'a' }, { rating: 5, notes: 3 }, 5)
    const b = rec({ rating: 7, notes: 'b' }, { rating: 4, notes: 8 }, 8)
    expect(canonical(mergeRecords(a, b))).toBe(canonical(mergeRecords(b, a)))
    const m = mergeRecords(a, b)
    expect(sameRecord(mergeRecords(m, a), m)).toBe(true)
    expect(sameRecord(mergeRecords(m, m), m)).toBe(true)
  })

  it('con el mismo reloj, los dos lados eligen el mismo valor', () => {
    const a = rec({ series: 'Nacidos de la bruma' }, { series: 7 })
    const b = rec({ series: 'Mistborn' }, { series: 7 })
    expect(mergeRecords(a, b).series).toBe(mergeRecords(b, a).series)
  })

  it('quitar un campo también viaja (el campo vacío con reloj más nuevo gana)', () => {
    const conSaga = rec({ series: 'Dune' }, { series: 3 }, 3)
    const sinSaga = rec({}, { series: 9 }, 9)
    const m = mergeRecords(conSaga, sinSaga)
    expect('series' in m).toBe(false)
    expect(m.clocks).toEqual({ series: 9 })
    // Y al revés: si lo que se puso es más nuevo que el quitar, se queda.
    expect(mergeRecords(rec({ series: 'Otra' }, { series: 12 }), sinSaga).series).toBe('Otra')
  })

  it('el borrado es un campo más: borrar y luego cambiar otro campo en otro sitio sigue borrado', () => {
    const borrado = rec({ deleted: 1, rating: 5 }, { deleted: 10, rating: 1 }, 10)
    const editado = rec({ deleted: 0, rating: 8 }, { deleted: 1, rating: 12 }, 12)
    expect(mergeRecords(borrado, editado)).toMatchObject({ deleted: 1, rating: 8 })
    // Deshacer el borrado (un cambio más nuevo de «deleted») lo recupera.
    const deshecho = rec({ deleted: 0, rating: 5 }, { deleted: 20, rating: 1 }, 20)
    expect(mergeRecords(borrado, deshecho).deleted).toBe(0)
  })

  it('un registro sin relojes (anterior a la fase 3) cuenta todos sus campos en su updatedAt', () => {
    const viejo = rec({ rating: 4, notes: 'x' }, undefined, 50)
    expect(clocksOf(viejo)).toEqual({ rating: 50, notes: 50 })
    const nuevo = rec({ rating: 9, notes: 'x' }, { rating: 60, notes: 40 }, 60)
    expect(mergeRecords(viejo, nuevo)).toMatchObject({ rating: 9, notes: 'x' })
  })

  it('las listas y objetos se comparan enteros y sin depender del orden de las claves', () => {
    const a = rec({ imported: { review: 'r', privateNotes: 'p' } }, { imported: 2 })
    const b = rec({ imported: { privateNotes: 'p', review: 'r' } }, { imported: 2 })
    expect(sameRecord(a, b)).toBe(true)
  })

  it('no lleva dirty al resultado', () => {
    const a = { ...rec({ rating: 1 }, { rating: 1 }), dirty: 1 }
    expect('dirty' in mergeRecords(a, a)).toBe(false)
  })
})

describe('relojes de un cambio local', () => {
  it('solo los campos que cambian toman la hora nueva', () => {
    const antes = rec({ rating: 5, notes: 'a' }, { rating: 3, notes: 4 }, 4)
    expect(touchClocks(antes, { ...antes, rating: 7 }, 9)).toEqual({ rating: 9, notes: 4 })
  })

  it('un campo que desaparece toma la hora nueva', () => {
    const antes = rec({ series: 'Dune' }, { series: 3 }, 3)
    const { series: _s, ...despues } = antes
    expect(touchClocks(antes, despues, 9)).toEqual({ series: 9 })
  })

  it('un registro nuevo pone hora a todos sus campos', () => {
    expect(touchClocks(undefined, { id: 'x', updatedAt: 5, rating: 0, title: 'T' }, 5)).toEqual({ rating: 5, title: 5 })
  })

  it('un registro sin relojes los recibe de su updatedAt al cambiar', () => {
    const antes = rec({ rating: 5, notes: 'a' }, undefined, 4)
    expect(touchClocks(antes, { ...antes, notes: 'b' }, 9)).toEqual({ rating: 4, notes: 9 })
  })
})
