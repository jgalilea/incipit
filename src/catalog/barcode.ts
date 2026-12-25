/**
 * Leer de la cámara el ISBN de un libro: con `BarcodeDetector` si el navegador sabe leer EAN-13 y,
 * si no (o si falla), con ZXing, que se carga solo entonces.
 */
import { frame, type Detect } from '../ui/CameraScanner'
import { isBookEan, isEan13 } from './isbn'

/** Fallos seguidos del detector del navegador antes de pasar a ZXing. */
const NATIVE_FAILURES = 2

/** De lo leído en un fotograma: el ISBN si lo hay (el complemento del precio y otros códigos se ignoran). */
export const pickCode = (codes: string[]): string | null => codes.find(isBookEan) ?? codes.find(isEan13) ?? null

async function zxing(): Promise<Detect> {
  const { decodeEan13s } = await import('./ean13')
  const canvas = document.createElement('canvas')
  return async (video) => {
    // Las barras son finas: la imagen, más grande que la del QR.
    const img = frame(video, canvas, 1280)
    if (!img) return null
    const data = new Uint8ClampedArray(img.width * img.height)
    for (let i = 0; i < data.length; i++) data[i] = (img.data[i * 4]! * 306 + img.data[i * 4 + 1]! * 601 + img.data[i * 4 + 2]! * 117) >> 10
    return pickCode(decodeEan13s({ data, width: img.width, height: img.height }, isBookEan))
  }
}

export async function createIsbnDetector(): Promise<Detect> {
  let native: Detect | null = null
  try {
    const Native = window.BarcodeDetector
    const formats = Native ? await Native.getSupportedFormats?.() : undefined
    if (Native && (!formats || formats.includes('ean_13'))) {
      const detector = new Native({ formats: ['ean_13'] })
      native = async (video) => pickCode((await detector.detect(video)).map((c) => c.rawValue))
    }
  } catch {
    native = null
  }
  if (!native) return zxing()
  let failures = 0
  let fallback: Detect | null = null
  return async (video) => {
    if (fallback) return fallback(video)
    try {
      const code = await native(video)
      failures = 0
      return code
    } catch (e) {
      // Hay navegadores que lo anuncian y luego no funciona.
      if (++failures < NATIVE_FAILURES) throw e
      fallback = await zxing()
      return fallback(video)
    }
  }
}
