/**
 * Portadas de Open Library. Tamaños comprobados: S = 36 px de ancho,
 * M = 180 px, L ≈ 300 px.
 *
 * Una portada «válida» existe y tiene proporción de portada: Open Library
 * guarda a veces imágenes que no lo son (una página, un logotipo, una foto
 * apaisada). El resultado se guarda en IndexedDB para no repetir la prueba.
 */
import { db } from '../db/db'

export type CoverSize = 'S' | 'M' | 'L'

export const coverUrl = (id: number, size: CoverSize = 'M') => `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`

/** Alto entre ancho de una portada razonable: de 1,2 (casi cuadrada) a 2,1 (muy estrecha). */
export function hasCoverShape(width: number, height: number): boolean {
  if (width < 20 || height < 20) return false
  const ratio = height / width
  return ratio >= 1.2 && ratio <= 2.1
}

/**
 * Mide una portada. `missing`: Open Library dice que no hay (404, por
 * `default=false`); `timeout`: no llegó a tiempo (no se sabe).
 */
export function measure(id: number, ms = 15_000): Promise<{ width: number; height: number } | 'missing' | 'timeout'> {
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => {
      // Se cancela la descarga, que si no sigue ocupando la conexión.
      img.onload = img.onerror = null
      img.src = ''
      resolve('timeout')
    }, ms)
    img.onload = () => {
      clearTimeout(timer)
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve('missing')
    }
    // S basta para medir la proporción y pesa muy poco.
    img.src = `${coverUrl(id, 'S')}?default=false`
  })
}

/**
 * ¿Existe la portada y tiene forma de portada? Con caché en IndexedDB. Si no
 * llega a tiempo o no hay conexión, no se guarda nada (antes una portada lenta
 * quedaba marcada como mala para siempre) y se da por buena hasta saberlo.
 */
export async function checkCover(id: number): Promise<boolean> {
  const cached = await db.covers.get(id)
  if (cached) return cached.ok
  const size = await measure(id)
  if (size === 'timeout' || (size === 'missing' && typeof navigator !== 'undefined' && navigator.onLine === false)) return true
  const ok = size !== 'missing' && hasCoverShape(size.width, size.height)
  await db.covers.put({
    coverId: id,
    ok,
    width: size === 'missing' ? undefined : size.width,
    height: size === 'missing' ? undefined : size.height,
    checkedAt: Date.now(),
  })
  return ok
}
