/**
 * Textos de Ajustes. Aparte de strings.ts porque ese va entero en el JS del arranque, que tiene un
 * presupuesto (120 KB): estos solo los cargan las pantallas que los usan.
 */
import { daysBetween, today } from './lib/dates'

export const settingsText = {
  title: 'Ajustes',
  appearance: 'Apariencia',
  accent: 'Color de acento',
  theme: 'Tema',
  themes: { auto: 'Auto', light: 'Claro', dark: 'Oscuro' } as const,
  followsSystem: (dark: boolean) => `Sigue al sistema (ahora: ${dark ? 'oscuro' : 'claro'}).`,
  reading: 'Lectura',
  defaultUnit: 'Progreso por defecto',
  unitHint: 'Cada libro puede cambiarlo desde su propio editor de progreso.',
  country: 'Ediciones de',
  countryHint: (country: string) =>
    `Se prefieren las ediciones publicadas en ${country}. Si un libro no tiene, se usa otra en español.`,
  applyTitle: '¿Cambiar también los libros que ya tienes?',
  applyHint: 'Se buscan sus ediciones de nuevo, poco a poco. Las que elegiste tú y los datos que escribiste no se tocan.',
  applyNew: 'Solo los nuevos',
  applyAll: 'También los que tengo',
  applying: (left: number) =>
    left === 1 ? 'Actualizando las ediciones: queda un libro.' : `Actualizando las ediciones: quedan ${left.toLocaleString('es-ES')} libros.`,
  data: 'Tus datos',
  importGoodreads: 'Importar de Goodreads',
  importBackup: 'Importar copia',
  importBackupHint: 'JSON de Incipit (también de la versión 1)',
  exportBackup: 'Exportar copia',
  exportJson: 'Copia completa (JSON)',
  exportCsv: 'Hoja de cálculo (CSV)',
  review: 'Revisar la importación',
  about: 'Incipit',
  feedback: 'Sugerencias y errores',
  version: (v: string) => `Incipit ${v} · Sin anuncios y sin red social.`,
  privacy: 'Tus datos se guardan solo en este dispositivo. Al catálogo (Open Library) solo se envían títulos, autores e ISBN.',
  privacySynced: 'Tus datos están en este dispositivo y en el servidor de Incipit, para sincronizarlos. Al catálogo (Open Library) solo se envían títulos, autores e ISBN.',
  sync: 'Sincronizar dispositivos',
  privacyRow: 'Privacidad',
  wipe: 'Borrar los datos de este dispositivo',
  wipeAsk: 'Se borran de este dispositivo todos tus libros, lecturas, notas y ajustes, y la app queda como recién instalada. No se puede deshacer.',
  wipeSynced: 'Antes se desvincula de la sincronización: tus datos del servidor y tus otros dispositivos no cambian.',
  wipeExportFirst: 'Exportar una copia antes (JSON) →',
  wipeNeedsNetwork: 'Hace falta conexión: antes de borrar hay que desvincular este dispositivo de la sincronización.',
}

/** Hace cuánto fue algo, en días del calendario del dispositivo. */
function daysAgo(at: number, now: number): string {
  const days = daysBetween(today(new Date(at)), today(new Date(now))) - 1
  return days <= 0 ? 'hoy' : days === 1 ? 'ayer' : `hace ${days.toLocaleString('es-ES')} días`
}

/** El recordatorio de copia de la Biblioteca y la línea de Ajustes. */
export const backupText = {
  title: 'Copia de seguridad',
  only: (books: number) => `Tus ${books.toLocaleString('es-ES')} libros solo están en este dispositivo.`,
  last: (at: number | undefined, now: number) =>
    at === undefined ? 'Todavía no has guardado ninguna copia.' : `Última copia: ${daysAgo(at, now)}.`,
  settings: (at: number | undefined, now: number) =>
    at === undefined ? 'Todavía no has guardado ninguna copia en este dispositivo.' : `Última copia en este dispositivo: ${daysAgo(at, now)}.`,
  save: 'Guardar copia',
  sync: 'Activar la sincronización',
  later: 'Ahora no',
  saved: 'Copia guardada en tus descargas.',
  snoozed: 'De acuerdo. Te lo recordaré dentro de 30 días.',
  failed: 'No se ha podido guardar la copia.',
}
