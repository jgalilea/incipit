import { defineConfig, devices } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Pruebas de extremo a extremo contra la build de producción (vite preview),
 * que es la que lleva el service worker. Con el plugin de Cloudflare, `vite
 * preview` la sirve con workerd como en producción: el Worker de /api/* (con
 * una D1 local vacía en cada ejecución) y los recursos estáticos con su _headers.
 *
 * Los proyectos de Chromium usan el ya instalado en ~/.cache/ms-playwright (o CHROMIUM=/ruta).
 * Firefox y WebKit pasan solo el recorrido básico (tests/e2e/navegadores.spec.ts); se instalan con
 * `npx playwright install firefox webkit`.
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

/** Lo que solo vale para Chromium: los proyectos de otros navegadores no deben heredarlo. */
const chromium = {
  ...devices['Pixel 7'],
  browserName: 'chromium',
  launchOptions: { executablePath: installedChromium() },
} as const

const PORT = 4818
const CI = !!process.env.CI

// En este equipo /tmp es un tmpfs pequeño que otros proyectos llenan: workerd (D1 local) y Chromium
// fallaban con SQLITE_FULL. Sus temporales van al disco, dentro de node_modules (que git ignora).
const TMP = join(process.cwd(), 'node_modules/.tmp/e2e')
mkdirSync(TMP, { recursive: true })
process.env.TMPDIR ??= TMP

/**
 * En local, un Firefox o un WebKit que no está o no arranca (en Fedora, al de WebKit le faltan bibliotecas
 * del sistema) no hace fallar `npm run e2e`: su recorrido sale como saltado, con este aviso. En CI no se
 * comprueba nada de esto y la falta de un navegador es un fallo.
 */
function checkBrowsers(): void {
  // La configuración se carga también en cada proceso de pruebas: se comprueba una vez y se hereda.
  if (CI || process.env.INCIPIT_MISSING_BROWSERS !== undefined) return
  const missing = ['firefox', 'webkit'].filter((name) => {
    const probe = `require('@playwright/test').${name}.launch().then((b) => b.close()).then(() => process.exit(0), () => process.exit(1))`
    return spawnSync(process.execPath, ['-e', probe], { timeout: 60_000 }).status !== 0
  })
  process.env.INCIPIT_MISSING_BROWSERS = missing.join(' ')
  for (const name of missing)
    console.warn(
      `\n⚠ ${name} no está instalado o no arranca: su recorrido (navegadores.spec.ts) se salta aquí; en GitHub se prueba igual.\n` +
        `  Para probarlo: npx playwright install ${name} (y, si aun así no arranca, ver el error con --debug).\n`,
    )
}
checkBrowsers()

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // En CI (máquinas de GitHub, más pequeñas): dos a la vez y un reintento. Lo que solo pasa al
  // reintentar sale como «flaky» en el informe y como aviso en GitHub.
  workers: CI ? 2 : undefined,
  retries: CI ? 1 : 0,
  forbidOnly: CI,
  reporter: CI ? [['list'], ['github']] : [['list']],
  timeout: 30_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'es-ES',
    timezoneId: 'Europe/Madrid',
    trace: 'retain-on-failure',
    // El service worker pediría las portadas por su cuenta, fuera del Open Library
    // simulado. Solo lo usa la prueba sin conexión.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'movil', use: chromium, testIgnore: /(large-library|medidas)\.spec\.ts/ },
    // Las pruebas de tiempos con 1.000 libros (y la CPU frenada) van después y solas: en paralelo con las
    // demás, la máquina va cargada y los tiempos salen inflados (como el presupuesto de CPU del Worker).
    {
      name: 'rendimiento',
      use: chromium,
      testMatch: /large-library\.spec\.ts/,
      dependencies: ['movil'],
    },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: /navegadores\.spec\.ts/ },
    // WebKit, con el perfil de un iPhone: lo más parecido a Safari sin un iPhone.
    { name: 'webkit', use: { ...devices['iPhone 15'] }, testMatch: /navegadores\.spec\.ts/ },
    // Las medidas de la fase 5 (MEDIR=1 npx playwright test medidas): solas, de una en una y sin reintentos.
    ...(process.env.MEDIR ? [{ name: 'medidas', use: chromium, testMatch: /medidas\.spec\.ts/, fullyParallel: false, workers: 1, retries: 0 }] : []),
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
