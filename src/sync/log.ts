/**
 * Registro técnico de la sincronización: lo último que pasó (peticiones,
 * tiempos, errores), para verlo en «Detalles técnicos» y poder contarlo.
 *
 * Va en localStorage y no en IndexedDB a propósito: si la base de datos se
 * queda bloqueada (otra pestaña congelada a medias), el registro tiene que
 * seguir funcionando. Sin datos personales: solo rutas, códigos, tiempos y
 * recuentos.
 */
const KEY = 'incipit-sync-log'
const MAX = 80

let lines: string[] | null = null

function load(): string[] {
  if (lines) return lines
  try {
    lines = JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]
  } catch {
    lines = []
  }
  return lines
}

export function syncLog(message: string): void {
  const d = new Date()
  const time = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${d.toTimeString().slice(0, 8)}.${String(d.getMilliseconds()).padStart(3, '0')}`
  const all = load()
  all.push(`${time} ${message}`)
  if (all.length > MAX) all.splice(0, all.length - MAX)
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // Sin localStorage (modo privado lleno…): se queda en memoria.
  }
}

export function getSyncLog(): string[] {
  return [...load()]
}
