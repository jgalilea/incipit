import { describe, expect, it } from 'vitest'
import { BASE_REFERENCE_MS, cpuBudget, MAX_SCALE, measureReference } from './test/budget'

describe('presupuesto de CPU según la máquina', () => {
  it('en local no se ajusta, tarde lo que tarde la referencia', () => {
    expect(cpuBudget(6, BASE_REFERENCE_MS * 2, false)).toBe(6)
    expect(cpuBudget(6, BASE_REFERENCE_MS / 2, false)).toBe(6)
  })

  it('en CI, una máquina el doble de lenta tiene el doble; una más rápida, lo de siempre', () => {
    expect(cpuBudget(6, BASE_REFERENCE_MS, true)).toBeCloseTo(6)
    expect(cpuBudget(6, BASE_REFERENCE_MS * 2, true)).toBeCloseTo(12)
    expect(cpuBudget(6, BASE_REFERENCE_MS / 2, true)).toBe(6)
  })

  it('en CI, el código que gasta un 50 % más de la cuenta sigue fallando en una máquina lenta', () => {
    const slower = 1.8
    const regression = 6 * 1.5 * slower
    expect(regression).toBeGreaterThan(cpuBudget(6, BASE_REFERENCE_MS * slower, true))
  })

  it('tiene tope, y una referencia sin medir no lo cambia', () => {
    expect(cpuBudget(6, BASE_REFERENCE_MS * 50, true)).toBe(6 * MAX_SCALE)
    expect(cpuBudget(6, NaN, true)).toBe(6)
  })

  it('la referencia es la mediana de las medidas', () => {
    // Un reloj falso: cada medida son dos lecturas. Duraciones 5, 1 y 2.
    const readings = [0, 5, 5, 6, 6, 8]
    expect(measureReference(() => readings.shift()!, 3)).toBe(2)
  })
})
