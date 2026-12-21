import type { IsoDate } from './model'

/**
 * Fechas sin hora. Se calculan a mediodía UTC para que ningún huso horario
 * desplace un día (lección de la v1 con las fechas de Goodreads).
 */

const DAY = 86_400_000

const pad = (n: number) => String(n).padStart(2, '0')

/** Fecha local de hoy (la del usuario, no la de UTC). */
export function today(now: Date = new Date()): IsoDate {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

export function toUtcNoon(date: IsoDate): number {
  const [y, m, d] = date.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!, 12)
}

export function fromUtc(ms: number): IsoDate {
  const d = new Date(ms)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtc(toUtcNoon(date) + days * DAY)
}

/** Días de lectura, contando el primero y el último: empezar y acabar el mismo día = 1. */
export function daysBetween(start: IsoDate, end: IsoDate): number {
  return Math.round((toUtcNoon(end) - toUtcNoon(start)) / DAY) + 1
}

export function isIsoDate(value: unknown): value is IsoDate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  return fromUtc(toUtcNoon(value)) === value
}

export const MONTHS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const

const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'] as const

/** «14 ene 2026» */
export function formatDate(date: IsoDate): string {
  const [y, m, d] = date.split('-').map(Number)
  return `${d} ${SHORT_MONTHS[m! - 1]} ${y}`
}

/** «21.12.26», como la cabecera del boceto. */
export function formatDateDots(date: IsoDate): string {
  const [y, m, d] = date.split('-')
  return `${d}.${m}.${y!.slice(2)}`
}

/** «03.12», para «Desde 03.12». */
export function formatDayMonth(date: IsoDate): string {
  const [, m, d] = date.split('-')
  return `${d}.${m}`
}

export function yearOf(date: IsoDate): number {
  return Number(date.slice(0, 4))
}
