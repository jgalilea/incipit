import { defineConfig, devices } from '@playwright/test'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Pruebas de extremo a extremo contra la build de producción (vite preview),
 * que es la que lleva el service worker. Con el plugin de Cloudflare, `vite
 * preview` la sirve con workerd como en producción: el Worker de /api/* (con
 * una D1 local vacía en cada ejecución) y los recursos estáticos con su _headers.
 *
 * Usa el Chromium ya instalado en ~/.cache/ms-playwright (o CHROMIUM=/ruta).
 * Open Library no se toca: las pruebas responden con datos fijos (tests/e2e/fixtures).
 */
export function installedChromium(): string | undefined {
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

// En este equipo /tmp es un tmpfs pequeño que otros proyectos llenan: workerd (D1 local) y Chromium
// fallaban con SQLITE_FULL. Sus temporales van al disco, dentro de node_modules (que git ignora).
const TMP = join(process.cwd(), 'node_modules/.tmp/e2e')
mkdirSync(TMP, { recursive: true })
process.env.TMPDIR ??= TMP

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
    { name: 'movil', use: { ...devices['Pixel 7'], browserName: 'chromium' }, testIgnore: /large-library\.spec\.ts/ },
    // Las pruebas de tiempos con 1.000 libros (y la CPU frenada) van después y solas: en paralelo con las
    // demás, la máquina va cargada y los tiempos salen inflados (como el presupuesto de CPU del Worker).
    {
      name: 'rendimiento',
      use: { ...devices['Pixel 7'], browserName: 'chromium' },
      testMatch: /large-library\.spec\.ts/,
      dependencies: ['movil'],
    },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
    // D1 en memoria: cada ejecución empieza sin cuentas (vite.config.ts). El
    // secreto de Turnstile sale de .dev.vars si existe; si no, de aquí.
    env: { INCIPIT_E2E: '1', TURNSTILE_SECRET: 'local-bypass' },
  },
})
