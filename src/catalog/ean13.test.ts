import { describe, expect, it } from 'vitest'
import { ean13Modules } from './barcodeImage'
import { pickCode } from './barcode'
import { decodeEan13, decodeEan13s, rotate, type Gray } from './ean13'
import { isBookEan } from './isbn'

/** Un código negro sobre blanco, centrado, con módulos de 3 puntos. */
function image(code: string): Gray {
  const width = 400
  const height = 200
  const data = new Uint8ClampedArray(width * height).fill(235)
  const modules = ean13Modules(code)
  const x0 = (width - modules.length * 3) / 2
  for (let y = 40; y < 160; y++)
    [...modules].forEach((m, i) => m === '1' && data.fill(16, y * width + x0 + i * 3, y * width + x0 + i * 3 + 3))
  return { data, width, height }
}

describe('lectura con ZXing', () => {
  it('lee un EAN-13, también girado en cualquiera de los dos sentidos', () => {
    for (const code of ['9788408163435', '9791387600006', '8412345678905']) expect(decodeEan13(image(code))).toBe(code)
    const turned = rotate(image('9788408163435'))
    expect([turned.width, turned.height]).toEqual([200, 400])
    expect(decodeEan13(turned)).toBe('9788408163435')
    expect(decodeEan13(rotate(rotate(turned)))).toBe('9788408163435')
  })

  it('con otro código encima y barras de más al lado (el precio), se queda con el del libro', () => {
    const book = image('9788408163435')
    const other = image('8412345678905')
    const data = new Uint8ClampedArray(400 * 400).fill(235)
    // El que no es de un libro, arriba; el del libro, abajo, con su complemento a la derecha.
    data.set(other.data, 0)
    data.set(book.data, 400 * 200)
    for (let y = 240; y < 360; y++) for (let x = 368; x < 398; x += 6) data.fill(16, y * 400 + x, y * 400 + x + 2)
    const codes = decodeEan13s({ data, width: 400, height: 400 }, isBookEan)
    expect(pickCode(codes)).toBe('9788408163435')
  })

  it('de lo leído se elige el ISBN, aunque venga después de otro código', () => {
    expect(pickCode(['51995', '8412345678905', '9788408163435'])).toBe('9788408163435')
    expect(pickCode(['8412345678905'])).toBe('8412345678905')
    expect(pickCode(['51995'])).toBeNull()
  })

  it('sin código, nada', () => {
    expect(decodeEan13({ data: new Uint8ClampedArray(100 * 100).fill(128), width: 100, height: 100 })).toBeNull()
  })
})
