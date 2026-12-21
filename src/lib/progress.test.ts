import { describe, expect, it } from 'vitest'
import type { Reading } from './model'
import { currentFraction, effectiveUnit, fromInput, pageOf, percentOf, step, withProgress } from './progress'
import { clampRating, fromGoodreads, ratingText, ratingWord } from './rating'
import { daysBetween, formatDate, isIsoDate, today } from './dates'

const reading: Reading = { id: 'r', bookId: 'b', start: '2026-12-01', end: null, result: 'ongoing', progress: [], updatedAt: 0, deleted: 0 }

describe('progreso', () => {
  it('±5 % en porcentaje y ±10 páginas en páginas', () => {
    expect(step(0.5, 1, 'percent')).toBeCloseTo(0.55)
    expect(step(0.02, -1, 'percent')).toBe(0)
    expect(pageOf(step(288 / 464, 1, 'pages', 464), 464)).toBe(298)
    expect(step(0.99, 1, 'pages', 464)).toBe(1)
  })

  it('la página escrita se recupera exacta', () => {
    for (const p of [1, 99, 288, 463, 464]) expect(pageOf(fromInput(p, 'pages', 464), 464)).toBe(p)
    expect(percentOf(fromInput(62, 'percent'))).toBe(62)
  })

  it('sin páginas conocidas solo se puede usar %', () => {
    expect(effectiveUnit('pages', 'percent', undefined)).toBe('percent')
    expect(effectiveUnit(null, 'pages', 300)).toBe('pages')
    expect(effectiveUnit(null, 'percent', 300)).toBe('percent')
  })

  it('una marca por día: la de hoy sustituye a la anterior de hoy', () => {
    let r = withProgress(reading, 0.3, '2026-12-20')
    r = withProgress(r, 0.4, '2026-12-21')
    r = withProgress(r, 0.45, '2026-12-21')
    expect(r.progress).toEqual([
      { date: '2026-12-20', fraction: 0.3 },
      { date: '2026-12-21', fraction: 0.45 },
    ])
    expect(currentFraction(r)).toBe(0.45)
    expect(reading.progress).toEqual([])
  })
})

describe('puntuación', () => {
  it('palabras de 0 a 10', () => {
    expect(ratingWord(0)).toBe('Sin puntuar')
    expect(ratingWord(1)).toBe('Un suplicio')
    expect(ratingWord(10)).toBe('Imprescindible')
    expect(ratingText(9)).toBe('9 de 10, Excelente')
  })

  it('limita y convierte las estrellas de Goodreads (×2)', () => {
    expect(clampRating(14)).toBe(10)
    expect(clampRating(Number.NaN)).toBe(0)
    expect(fromGoodreads(4)).toBe(8)
    expect(fromGoodreads(0)).toBe(0)
  })
})

describe('fechas', () => {
  it('cuenta el primer y el último día, también al cambiar de hora', () => {
    expect(daysBetween('2026-01-02', '2026-01-14')).toBe(13)
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(3)
    expect(daysBetween('2026-12-21', '2026-12-21')).toBe(1)
  })

  it('formatos y validación', () => {
    expect(formatDate('2026-01-14')).toBe('14 ene 2026')
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(isIsoDate('2026-02-28')).toBe(true)
    expect(today(new Date(2026, 11, 21, 23, 59))).toBe('2026-12-21')
  })
})
