/**
 * Lectura de un EAN-13 en una imagen con ZXing, para los navegadores sin `BarcodeDetector` (iPhone,
 * el ordenador). Se carga solo al abrir el escáner, y solo lo necesario de la biblioteca (unos
 * 14 KB comprimidos, medido). ZXing lee líneas horizontales: se prueba también la imagen girada,
 * porque el móvil se sujeta de cualquiera de las dos formas.
 */
import BinaryBitmap from '@zxing/library/esm/core/BinaryBitmap'
import HybridBinarizer from '@zxing/library/esm/core/common/HybridBinarizer'
import EAN13Reader from '@zxing/library/esm/core/oned/EAN13Reader'
import RGBLuminanceSource from '@zxing/library/esm/core/RGBLuminanceSource'

/** Luminancia (0-255) por punto, por filas. */
export interface Gray {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** La imagen girada 90 grados. */
export function rotate({ data, width, height }: Gray): Gray {
  const out = new Uint8ClampedArray(data.length)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) out[x * height + (height - 1 - y)] = data[y * width + x]!
  return { data: out, width: height, height: width }
}

function read({ data, width, height }: Gray): string | null {
  try {
    return new EAN13Reader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(data, width, height)))).getText()
  } catch {
    // No hay código en esta imagen (o no se ha leído bien).
    return null
  }
}

/** Un trozo de la imagen: desde (x, y), de `w` × `h`. */
function crop({ data, width }: Gray, x: number, y: number, w: number, h: number): Gray {
  const out = new Uint8ClampedArray(w * h)
  for (let row = 0; row < h; row++) out.set(data.subarray((y + row) * width + x, (y + row) * width + x + w), row * w)
  return { data: out, width: w, height: h }
}

export const decodeEan13 = (image: Gray): string | null => read(image) ?? read(rotate(image))

/**
 * Los códigos de la imagen. ZXing da uno por imagen: si el que sale no vale (`wanted`), se mira
 * también por mitades, porque en algunas contraportadas hay dos.
 */
export function decodeEan13s(image: Gray, wanted: (code: string) => boolean): string[] {
  const first = decodeEan13(image)
  if (!first) return []
  if (wanted(first)) return [first]
  const { width: w, height: h } = image
  const halves = [
    crop(image, 0, 0, w, h >> 1),
    crop(image, 0, h - (h >> 1), w, h >> 1),
    crop(image, 0, 0, w >> 1, h),
    crop(image, w - (w >> 1), 0, w >> 1, h),
  ]
  for (const half of halves) {
    const code = decodeEan13(half)
    if (code && wanted(code)) return [code, first]
  }
  return [first]
}
