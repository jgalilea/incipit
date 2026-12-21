import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACCENTS, BACKGROUNDS, contrast } from './appearance'

/**
 * Contraste de los 8 acentos en los dos temas (WCAG AA):
 *  - texto encima del relleno: 4,5:1 (texto pequeño, como «Lo terminé»);
 *  - acento como texto sobre el fondo: 4,5:1;
 *  - relleno frente al fondo: 3:1 (elementos gráficos), salvo los acentos
 *    claros (amarillo, rosa, naranja), que nunca transmiten información solos.
 */
describe('contraste de los acentos', () => {
  for (const a of ACCENTS) {
    for (const mode of ['light', 'dark'] as const) {
      it(`${a.name} en ${mode === 'light' ? 'claro' : 'oscuro'}`, () => {
        const col = a[mode]
        expect(contrast(col.on, col.fill)).toBeGreaterThanOrEqual(4.5)
        expect(contrast(col.text, BACKGROUNDS[mode])).toBeGreaterThanOrEqual(4.5)
      })
    }
  }

  it('el CSS y la tabla de acentos coinciden', () => {
    const css = readFileSync(new URL('../styles/tokens.css', import.meta.url), 'utf8').toLowerCase()
    for (const a of ACCENTS) {
      for (const v of [a.light.fill, a.light.on, a.light.text, a.dark.fill, a.dark.on, a.dark.text]) {
        expect(css, `${a.id}: falta ${v}`).toContain(v)
      }
    }
  })
})

describe('contraste de los textos', () => {
  it('ink-3 se lee en claro y en oscuro', () => {
    expect(contrast('#767676', BACKGROUNDS.light)).toBeGreaterThanOrEqual(4.5)
    expect(contrast('#8a8a8a', BACKGROUNDS.dark)).toBeGreaterThanOrEqual(4.5)
  })
})
