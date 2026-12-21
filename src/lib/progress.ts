/**
 * Progreso de la lectura en curso: opcional y sin fricción.
 *
 * Se guarda como fracción del libro (0-1) con un historial de una marca por
 * día, que el resumen anual usa para repartir las páginas según el ritmo real.
 * Guardar la fracción (y no la página) permite trabajar en % aunque no se
 * sepa el número de páginas; con páginas, `round(fracción × páginas)` devuelve
 * exactamente la página anotada.
 */
import type { IsoDate, ProgressMark, ProgressUnit, Reading } from './model'

export const PERCENT_STEP = 0.05
export const PAGE_STEP = 10

export function currentFraction(r: Reading | undefined): number {
  return r?.progress.at(-1)?.fraction ?? 0
}

export function clampFraction(f: number): number {
  if (!Number.isFinite(f)) return 0
  return Math.max(0, Math.min(1, f))
}

/** Anota el progreso de hoy (sustituye la marca de hoy si ya había una). */
export function withProgress(r: Reading, fraction: number, date: IsoDate): Reading {
  const f = clampFraction(fraction)
  const progress: ProgressMark[] = r.progress.filter((m) => m.date !== date)
  progress.push({ date, fraction: f })
  progress.sort((a, b) => a.date.localeCompare(b.date))
  return { ...r, progress }
}

/** Unidad efectiva: la del libro, o la de Ajustes. Sin páginas conocidas, solo %. */
export function effectiveUnit(bookUnit: ProgressUnit | null, defaultUnit: ProgressUnit, pages?: number): ProgressUnit {
  const unit = bookUnit ?? defaultUnit
  return unit === 'pages' && pages ? 'pages' : 'percent'
}

export const percentOf = (fraction: number) => Math.round(clampFraction(fraction) * 100)
export const pageOf = (fraction: number, pages: number) => Math.round(clampFraction(fraction) * pages)

/** Un paso adelante o atrás: ±5 % o ±10 páginas. */
export function step(fraction: number, direction: 1 | -1, unit: ProgressUnit, pages?: number): number {
  if (unit === 'pages' && pages) return clampFraction((pageOf(fraction, pages) + direction * PAGE_STEP) / pages)
  return clampFraction(fraction + direction * PERCENT_STEP)
}

/** Lo que se escribe en el campo: un porcentaje o una página. */
export function fromInput(value: number, unit: ProgressUnit, pages?: number): number {
  if (unit === 'pages' && pages) return clampFraction(Math.round(value) / pages)
  return clampFraction(value / 100)
}
