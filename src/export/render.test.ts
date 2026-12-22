import { describe, expect, it } from 'vitest'
import { wallLayout } from './render'

const FORMATS = { '9:16': [360, 640], '4:5': [360, 450], '1:1': [360, 360] } as const
// Placa aproximada de «Mi año en libros · 2026» con la cifra a 64 (a 44 en 1:1).
const plate = (f: keyof typeof FORMATS) => (f === '1:1' ? [150, 94] : [150, 110])

describe('muro de portadas', () => {
  for (const [f, [W, H]] of Object.entries(FORMATS) as [keyof typeof FORMATS, readonly [number, number]][]) {
    for (const n of [1, 2, 3, 5, 6, 7, 12, 19, 45, 120]) {
      it(`${f}, ${n} libros: caben todos, la placa no tapa ninguno y las casillas parecen portadas`, () => {
        const [pw, ph] = plate(f)
        const L = wallLayout(n, W, H, pw!, ph!)
        const w = W / L.cols
        const h = H / L.rows
        // Todas las casillas: libros + placa + sobrantes.
        expect(L.cols * L.rows).toBe(n + L.blockCols * L.blockRows + L.empty)
        // La placa cabe en su bloque.
        expect(L.blockCols * w).toBeGreaterThanOrEqual(pw! - 1e-6)
        expect(L.blockRows * h).toBeGreaterThanOrEqual(ph! - 1e-6)
        // Forma de portada: entre 1,05 y 2,1 de alto por ancho.
        expect(h / w).toBeGreaterThanOrEqual(1.05)
        expect(h / w).toBeLessThanOrEqual(2.1)
        // Las sobrantes caben en la fila de abajo, junto a la placa.
        expect(L.blockCols + L.empty).toBeLessThanOrEqual(L.cols)
        // La placa (con las sobrantes) no se come más de un tercio de la imagen; con pocos libros, algo más.
        const plateShare = ((L.blockCols * L.blockRows + L.empty) * w * h) / (W * H)
        if (n >= 12) expect(plateShare).toBeLessThanOrEqual(0.34)
        else if (n >= 6) expect(plateShare).toBeLessThanOrEqual(0.45)
      })
    }
  }
})
