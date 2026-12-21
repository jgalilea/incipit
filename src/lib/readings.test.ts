import { describe, expect, it } from 'vitest'
import type { Reading } from './model'
import { changeStatus, deduceStatus, deleteReading, editReading, openReading, readingDays } from './readings'

const TODAY = '2026-12-21'
let n = 0
const newId = () => `r${++n}`
const r = (id: string, start: string | null, end: string | null, result: Reading['result']): Reading => ({
  id,
  bookId: 'b',
  start,
  end,
  result,
  progress: [],
  updatedAt: 0,
  deleted: 0,
})

describe('changeStatus', () => {
  it('Leyendo abre una lectura con fecha de hoy', () => {
    const c = changeStatus('b', 'toRead', [], 'reading', TODAY, newId)!
    expect(c.status).toBe('reading')
    expect(c.readings).toHaveLength(1)
    expect(c.readings[0]).toMatchObject({ start: TODAY, end: null, result: 'ongoing' })
    expect(c.message).toBe('Lectura empezada hoy')
  })

  it('si ya estaba leído, Leyendo es una relectura', () => {
    const prev = [r('a', '2015-03-12', '2015-04-09', 'finished')]
    const c = changeStatus('b', 'read', prev, 'reading', TODAY, newId)!
    expect(c.readings).toHaveLength(2)
    expect(c.message).toBe('Relectura empezada hoy')
    // No modifica la lista original (deshacer depende de ello).
    expect(prev[0]!.end).toBe('2015-04-09')
  })

  it('si estaba abandonado, Leyendo retoma la última lectura', () => {
    const c = changeStatus('b', 'abandoned', [r('a', '2026-10-01', '2026-10-20', 'abandoned')], 'reading', TODAY, newId)!
    expect(c.readings).toHaveLength(1)
    expect(c.readings[0]).toMatchObject({ start: '2026-10-01', end: null, result: 'ongoing' })
    expect(c.message).toBe('Retomas la lectura que habías dejado')
  })

  it('Leído cierra la lectura abierta y cuenta el primer y el último día', () => {
    const c = changeStatus('b', 'reading', [r('a', '2026-12-08', null, 'ongoing')], 'read', TODAY, newId)!
    expect(c.readings[0]).toMatchObject({ end: TODAY, result: 'finished' })
    expect(c.message).toBe('Terminado hoy, en 14 días')
  })

  it('empezar y acabar el mismo día es 1 día', () => {
    const c = changeStatus('b', 'reading', [r('a', TODAY, null, 'ongoing')], 'read', TODAY, newId)!
    expect(c.message).toBe('Terminado hoy, en 1 día')
  })

  it('Abandonado cierra la lectura abierta como abandonada', () => {
    const c = changeStatus('b', 'reading', [r('a', '2026-12-01', null, 'ongoing')], 'abandoned', TODAY, newId)!
    expect(c.readings[0]).toMatchObject({ end: TODAY, result: 'abandoned' })
  })

  it('Leído sin lecturas anota una con fin hoy y sin inicio', () => {
    const c = changeStatus('b', 'toRead', [], 'read', TODAY, newId)!
    expect(c.readings[0]).toMatchObject({ start: null, end: TODAY, result: 'finished' })
  })

  it('Leído desde Abandonado cambia el resultado de la última lectura', () => {
    const c = changeStatus('b', 'abandoned', [r('a', '2026-01-01', '2026-02-01', 'abandoned')], 'read', TODAY, newId)!
    expect(c.readings[0]!.result).toBe('finished')
    expect(c.readings[0]!.end).toBe('2026-02-01')
  })

  it('Pendiente descarta la lectura en curso y conserva el historial', () => {
    const c = changeStatus(
      'b',
      'reading',
      [r('a', '2015-03-12', '2015-04-09', 'finished'), r('c', '2026-12-01', null, 'ongoing')],
      'toRead',
      TODAY,
      newId,
    )!
    expect(c.readings.map((x) => x.id)).toEqual(['a'])
    expect(c.message).toBe('Se descarta la lectura en curso')
  })

  it('no hace nada si el estado no cambia', () => {
    expect(changeStatus('b', 'read', [], 'read', TODAY, newId)).toBeNull()
  })

  it('nunca deja dos lecturas abiertas', () => {
    const c = changeStatus('b', 'toRead', [r('a', '2026-12-01', null, 'ongoing')], 'reading', TODAY, newId)!
    expect(c.readings.filter((x) => x.result === 'ongoing')).toHaveLength(1)
  })
})

describe('editReading', () => {
  const list = [r('a', '2015-03-12', '2015-04-09', 'finished'), r('c', '2026-12-01', null, 'ongoing')]

  it('no deja abrir una segunda lectura', () => {
    expect(editReading('reading', list, 'a', { end: null }, TODAY)).toEqual({ error: 'otherOpen' })
  })

  it('poner fin a la abierta la termina y el estado pasa a Leído', () => {
    const c = editReading('reading', list, 'c', { end: '2026-12-20' }, TODAY)
    expect('error' in c).toBe(false)
    if ('error' in c) return
    expect(c.status).toBe('read')
    expect(c.readings[1]).toMatchObject({ end: '2026-12-20', result: 'finished' })
  })

  it('rechaza un fin anterior al inicio y fechas futuras', () => {
    expect(editReading('read', list, 'a', { end: '2015-01-01' }, TODAY)).toEqual({ error: 'endBeforeStart' })
    expect(editReading('read', list, 'a', { end: '2027-01-01' }, TODAY)).toEqual({ error: 'future' })
  })

  it('quitar el fin reabre la lectura y el estado pasa a Leyendo', () => {
    const c = editReading('read', [r('a', '2026-11-01', '2026-11-20', 'finished')], 'a', { end: null }, TODAY)
    if ('error' in c) throw new Error(c.error)
    expect(c.status).toBe('reading')
    expect(openReading(c.readings)?.id).toBe('a')
  })
})

describe('lecturas terminadas sin fecha (importadas)', () => {
  const undated = [r('x', null, null, 'finished'), r('y', null, '2026-03-01', 'finished')]

  it('no cuentan como abiertas y van primero', () => {
    expect(openReading(undated)).toBeUndefined()
    const c = changeStatus('b', 'read', undated, 'reading', TODAY, newId)!
    expect(c.readings.map((x) => x.id).slice(0, 2)).toEqual(['x', 'y'])
    expect(c.message).toBe('Relectura empezada hoy')
  })

  it('editar solo el inicio no la reabre', () => {
    const c = editReading('read', undated, 'x', { start: '2020-01-01' }, TODAY)
    if ('error' in c) throw new Error(c.error)
    expect(c.status).toBe('read')
    expect(openReading(c.readings)).toBeUndefined()
  })
})

describe('deleteReading y deduceStatus', () => {
  it('eliminar la única lectura deja el libro en Pendiente', () => {
    const c = deleteReading('read', [r('a', '2026-01-01', '2026-01-10', 'finished')], 'a')
    expect(c.status).toBe('toRead')
    expect(c.readings).toEqual([])
    expect(c.message).toBe('Lectura 01 eliminada')
  })

  it('el estado sale de la última lectura', () => {
    const list = [r('a', '2015-01-01', '2015-02-01', 'finished'), r('b', '2026-01-01', '2026-02-01', 'abandoned')]
    expect(deduceStatus('read', list)).toBe('abandoned')
    expect(deduceStatus('toRead', list)).toBe('toRead')
  })
})

describe('readingDays', () => {
  it('cuenta hasta hoy si sigue abierta y devuelve null sin inicio', () => {
    expect(readingDays(r('a', '2026-12-20', null, 'ongoing'), TODAY)).toBe(2)
    expect(readingDays(r('a', null, '2026-12-20', 'finished'), TODAY)).toBeNull()
  })
})
