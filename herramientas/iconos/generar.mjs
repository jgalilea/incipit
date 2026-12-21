// Genera los iconos de la PWA (public/) con Inter Tight, la fuente de la app.
// Uso: node herramientas/iconos/generar.mjs
// Necesita el Chromium de Playwright (~/.cache/ms-playwright) o CHROMIUM=/ruta.
import { chromium } from 'playwright-core'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../../..')
// En base64: una página creada con setContent no puede leer archivos locales.
const font = readFileSync(join(root, 'src/assets/fonts/inter-tight-latin-wght-normal.woff2')).toString('base64')

function chromiumPath() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const base = join(homedir(), '.cache/ms-playwright')
  for (const d of readdirSync(base).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse()) {
    const p = join(base, d, 'chrome-linux64/chrome')
    if (existsSync(p)) return p
  }
  throw new Error('No encuentro Chromium')
}

/** `safe`: fracción del lado que ocupa el dibujo (los iconos «maskable» se recortan en círculo). */
const html = (size, safe) => `<!doctype html><style>
  @font-face { font-family: 'Inter Tight'; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
  html, body { margin: 0; }
  .i { position: relative; width: ${size}px; height: ${size}px; background: #2347ff; overflow: hidden; }
  .g { position: absolute; inset: ${((1 - safe) / 2) * size}px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: ${safe * size * 0.07}px; }
  .l { color: #fff; font: 800 ${safe * size * 0.62}px/0.72 'Inter Tight'; }
  .u { width: ${safe * size * 0.44}px; height: ${Math.max(3, safe * size * 0.06)}px; background: #fff; }
</style><div class="i"><div class="g"><span class="l">I</span><span class="u"></span></div></div>`

const ICONS = [
  ['icon-192.png', 192, 1],
  ['icon-512.png', 512, 1],
  ['apple-touch-icon.png', 180, 1],
  // Zona segura del 80 % para Android.
  ['icon-maskable-512.png', 512, 0.8],
]

const browser = await chromium.launch({ executablePath: chromiumPath() })
const page = await browser.newPage()
for (const [name, size, safe] of ICONS) {
  await page.setViewportSize({ width: size, height: size })
  await page.setContent(html(size, safe))
  await page.evaluate(async () => {
    await document.fonts.load("800 100px 'Inter Tight'")
    await document.fonts.ready
  })
  await page.locator('.i').screenshot({ path: join(root, 'public', name) })
  console.log(`public/${name}`)
}
await browser.close()
