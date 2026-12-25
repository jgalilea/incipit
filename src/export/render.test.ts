import { describe, expect, it } from 'vitest'
import { genreRows, wallLayout } from './render'

const FORMATS = { '9:16': [360, 640], '4:5': [360, 450], '1:1': [360, 360] } as const
// Placa aproximada de «Mi año en libros · 2026» con la cifra a 64 (a 44 en 1:1).
const plate = (f: keyof typeof FORMATS) => (f === '1:1' ? [150, 94] : [150, 110])

describe('muro de portadas', () => {
  for (const [f, [W, H]] of Object.entries(FORMATS) as [keyof typeof FORMATS, readonly [number, number]][]) {
    for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 12, 19, 45, 120]) {
      it(`${f}, ${n} libros: caben todos, sin recortar, y la placa tiene sitio`, () => {
        const [pw, ph] = plate(f)
        const L = wallLayout(n, W, H, pw!, ph!)
        // Todas caben dentro del lienzo, con su forma (2:3).
        expect(L.cols * L.rows).toBeGreaterThanOrEqual(n)
        expect(L.cols * L.rows - n).toBe(L.empty)
        expect(L.h / L.w).toBeCloseTo(1.5)
        expect(L.cols * L.w).toBeLessThanOrEqual(W + 1e-6)
        expect(L.rows * L.h).toBeLessThanOrEqual(H + 1e-6)
        // El texto de la placa cabe en su hueco (como mucho al 60 %), dentro del lienzo y sin tapar portadas.
        expect(L.scale).toBeGreaterThanOrEqual(0.6)
        expect(L.box.w).toBeGreaterThanOrEqual(pw! * L.scale - 1e-6)
        // Alto: el texto pequeño (60) no encoge; solo la cifra.
        expect(L.box.h).toBeGreaterThanOrEqual(60 + (ph! - 60) * L.scale - 1e-6)
        expect(L.box.x + L.box.w).toBeLessThanOrEqual(W + 1e-6)
        expect(L.box.y + L.box.h).toBeLessThanOrEqual(H + 1e-6)
        for (let k = 0; k < n; k++) {
          const x = (k % L.cols) * L.w
          const y = Math.floor(k / L.cols) * L.h
          const overlap =
            x < L.box.x + L.box.w - 1e-6 && x + L.w > L.box.x + 1e-6 && y < L.box.y + L.box.h - 1e-6 && y + L.h > L.box.y + 1e-6
          expect(overlap, `portada ${k}`).toBe(false)
        }
      })
    }
  }

  it('con 4 libros en 9:16, portadas grandes (dos columnas) y la cifra abajo', () => {
    const L = wallLayout(4, 360, 640, 150, 110)
    expect(L.cols).toBe(2)
    expect(L.box.y).toBeGreaterThan(400)
  })
})

describe('filas de la plantilla «Géneros»', () => {
  it('pocas van a tamaño completo; muchas se encogen; si no caben, se resumen las últimas', () => {
    expect(genreRows(3, '916', 400)).toEqual({ shown: 3, scale: 1 })
    const shrunk = genreRows(8, '916', 220)
    expect(shrunk.shown).toBe(8)
    expect(shrunk.scale).toBeGreaterThanOrEqual(0.62)
    expect(shrunk.scale).toBeLessThan(1)
    for (const format of ['916', '45', '11'] as const) {
      const all = genreRows(18, format, 180)
      expect(all.shown).toBeLessThan(18)
      expect(all.shown).toBeGreaterThan(1)
      expect(all.scale).toBeGreaterThanOrEqual(0.6)
    }
  })
})
