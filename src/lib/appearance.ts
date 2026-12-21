/**
 * Color de acento y tema. Los colores tienen que coincidir con
 * src/styles/tokens.css (allí los aplica el CSS; aquí los usan Ajustes, las
 * pruebas de contraste y la exportación de imágenes, que siempre va en claro).
 */
import type { AccentId, Theme } from './model'

export interface AccentColors {
  /** Relleno */
  fill: string
  /** Texto encima del relleno */
  on: string
  /** El acento como texto sobre el fondo */
  text: string
}

export interface Accent {
  id: AccentId
  name: string
  /** Nombre en oscuro, si cambia («Negro» pasa a «Blanco»). */
  darkName?: string
  light: AccentColors
  dark: AccentColors
}

const c = (fill: string, on: string, text: string): AccentColors => ({ fill, on, text })

export const ACCENTS: readonly Accent[] = [
  { id: 'blue', name: 'Azul', light: c('#2347ff', '#ffffff', '#2347ff'), dark: c('#2347ff', '#ffffff', '#8c9cff') },
  { id: 'red', name: 'Rojo', light: c('#e3260f', '#ffffff', '#d0200a'), dark: c('#e3260f', '#ffffff', '#ff7a63') },
  { id: 'orange', name: 'Naranja', light: c('#ff6b1a', '#0b0b0b', '#c2410c'), dark: c('#ff6b1a', '#0b0b0b', '#ff9157') },
  { id: 'yellow', name: 'Amarillo', light: c('#ffd400', '#0b0b0b', '#0b0b0b'), dark: c('#ffd400', '#0b0b0b', '#ffd400') },
  { id: 'green', name: 'Verde', light: c('#00875a', '#ffffff', '#00754e'), dark: c('#00875a', '#ffffff', '#3dd09a') },
  { id: 'violet', name: 'Violeta', light: c('#6b3cf5', '#ffffff', '#6b3cf5'), dark: c('#6b3cf5', '#ffffff', '#ab95ff') },
  { id: 'pink', name: 'Rosa', light: c('#ff4f9a', '#0b0b0b', '#d6246e'), dark: c('#ff4f9a', '#0b0b0b', '#ff8cbf') },
  {
    id: 'black',
    name: 'Negro',
    darkName: 'Blanco',
    light: c('#111111', '#ffffff', '#111111'),
    dark: c('#f2f2f2', '#0b0b0b', '#f2f2f2'),
  },
]

export const accentById = (id: AccentId): Accent => ACCENTS.find((a) => a.id === id) ?? ACCENTS[0]!

/** Fondos de cada tema (para las pruebas de contraste). */
export const BACKGROUNDS = { light: '#ffffff', dark: '#0e0e0e' } as const

export const APPEARANCE_KEY = 'incipit.appearance'

/**
 * Aplica el tema y el acento a <html> y guarda una copia síncrona en
 * localStorage, que index.html lee antes de pintar (sin parpadeo).
 */
export function applyAppearance(theme: Theme, accent: AccentId): void {
  const root = document.documentElement
  if (theme === 'auto') delete root.dataset.theme
  else root.dataset.theme = theme
  if (accent === 'blue') delete root.dataset.accent
  else root.dataset.accent = accent
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify({ theme, accent }))
  } catch {
    // Modo privado: la apariencia se aplica igual, solo puede parpadear al abrir.
  }
}

export function systemIsDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches
}

/** Relación de contraste WCAG entre dos colores #rrggbb. */
export function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!
  }
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m)
  return (x! + 0.05) / (y! + 0.05)
}
