import { defineConfig, devices } from '@playwright/test'
import { existsSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Pruebas de extremo a extremo contra la build de producción (vite preview),
 * que es la que lleva el service worker.
 *
 * Usa el Chromium ya instalado en ~/.cache/ms-playwright (o CHROMIUM=/ruta).
 * Open Library no se toca: las pruebas responden con datos fijos (tests/e2e/fixtures).
 */
function installedChromium(): string | undefined {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const base = join(homedir(), '.cache/ms-playwright')
  if (!existsSync(base)) return undefined
  const dirs = readdirSync(base)
    .filter((d) => /^chromium-\d+$/.test(d))
    .sort()
    .reverse()
  for (const d of dirs) {
    const p = join(base, d, 'chrome-linux64/chrome')
    if (existsSync(p)) return p
  }
  return undefined
}

const PORT = 4818

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
    // El service worker pediría las portadas por su cuenta, fuera del Open Library
    // simulado. Solo lo usa la prueba sin conexión.
    serviceWorkers: 'block',
    launchOptions: { executablePath: installedChromium() },
  },
  projects: [
    { name: 'movil', use: { ...devices['Pixel 7'], browserName: 'chromium' } },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
  },
})
