// Localiza playwright-core y un Chromium ya instalados. Todavía no hay
// package.json en la v2: se reutiliza lo que haya en la caché de npx y de
// Playwright. Se puede forzar con CHROMIUM=/ruta/a/chrome.
const fs = require('fs')
const path = require('path')
const os = require('os')

function cargaPlaywright() {
  try {
    return require('playwright-core')
  } catch {}
  const npx = path.join(os.homedir(), '.npm/_npx')
  for (const d of fs.existsSync(npx) ? fs.readdirSync(npx) : []) {
    const p = path.join(npx, d, 'node_modules/playwright-core')
    if (fs.existsSync(p)) return require(p)
  }
  throw new Error('No encuentro playwright-core: instálalo con «npm i -D playwright-core».')
}

function chromiumInstalado() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM
  const base = path.join(os.homedir(), '.cache/ms-playwright')
  const dirs = fs.existsSync(base)
    ? fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()
    : []
  for (const d of dirs) {
    const p = path.join(base, d, 'chrome-linux64/chrome')
    if (fs.existsSync(p)) return p
  }
  throw new Error('No encuentro Chromium: define CHROMIUM=/ruta/a/chrome o ejecuta «npx playwright install chromium».')
}

const { chromium } = cargaPlaywright()

module.exports = {
  chromium,
  lanza: () => chromium.launch({ executablePath: chromiumInstalado(), args: ['--no-sandbox'] }),
  /** URL file:// de un boceto, relativa a la carpeta bocetos/ del proyecto. */
  boceto: (nombre) => 'file://' + path.resolve(__dirname, '../../bocetos', nombre),
  /** Carpeta para capturas: la indicada o una temporal. */
  salida: (dir) => {
    const d = dir || path.join(os.tmpdir(), 'incipit-pruebas')
    fs.mkdirSync(d, { recursive: true })
    return d
  },
}
