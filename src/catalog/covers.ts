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

function measure(id: number): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => resolve(null), 15_000)
    img.onload = () => {
      clearTimeout(timer)
      resolve({ width: img.naturalWidth, height: img.naturalHeight })
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    // S basta para medir la proporción y pesa muy poco.
    img.src = `${coverUrl(id, 'S')}?default=false`
  })
}

/** ¿Existe la portada y tiene forma de portada? Con caché en IndexedDB. */
export async function checkCover(id: number): Promise<boolean> {
  const cached = await db.covers.get(id)
  if (cached) return cached.ok
  const size = await measure(id)
  // Un fallo de red no se guarda: se volverá a probar.
  if (!size && !navigator.onLine) return true
  const ok = !!size && hasCoverShape(size.width, size.height)
  await db.covers.put({ coverId: id, ok, width: size?.width, height: size?.height, checkedAt: Date.now() })
  return ok
}
