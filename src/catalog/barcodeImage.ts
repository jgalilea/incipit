/**
 * El dibujo de un EAN-13 (para las pruebas del lector, sin cámara): sus barras según la norma.
 */
const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']
const invert = (s: string) => [...s].map((b) => (b === '1' ? '0' : '1')).join('')
const R = L.map(invert)
const G = R.map((s) => [...s].reverse().join(''))

/** Los 95 módulos del código: «1» es barra negra. */
export function ean13Modules(code: string): string {
  const d = [...code].map(Number)
  const parity = PARITY[d[0]!]!
  const left = d.slice(1, 7).map((n, i) => (parity[i] === 'L' ? L : G)[n]!)
  const right = d.slice(7).map((n) => R[n]!)
  return `101${left.join('')}01010${right.join('')}101`
}
