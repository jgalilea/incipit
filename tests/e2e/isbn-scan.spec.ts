/**
 * Escanear el código de barras de un libro (fase 4), con una cámara simulada: Chromium usa como
 * cámara un vídeo (Y4M) con el EAN-13. En Linux no hay BarcodeDetector, así que se prueba la lectura
 * con ZXing. Con CAPTURAS=/carpeta, además se capturan las pantallas.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Browser, type Page, type PlaywrightWorkerArgs } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installedChromium } from '../../playwright.config'
import { ean13Modules } from '../../src/catalog/barcodeImage'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.CAPTURAS
const W = 640
const H = 480

/** Vídeo Y4M de un código negro sobre blanco, centrado; `turned`, con las barras en horizontal. */
function barcodeVideo(code: string, path: string, turned = false): void {
  const modules = ean13Modules(code)
  const cell = 3
  const length = modules.length * cell
  const y = Buffer.alloc(W * H, 235)
  const from = Math.floor(((turned ? H : W) - length) / 2)
  for (let i = 0; i < length; i++) {
    if (modules[Math.floor(i / cell)] !== '1') continue
    if (turned) y.fill(16, (from + i) * W + 220, (from + i) * W + 420)
    else for (let row = 140; row < 340; row++) y[row * W + from + i] = 16
  }
  const uv = Buffer.alloc((W / 2) * (H / 2), 128)
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv, uv])
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: 10 }, () => frame)]))
}

interface Camera {
  page: Page
  browser: Browser
  close: () => Promise<void>
}

async function camera(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string,
  code: string,
  opts: { turned?: boolean; scheme?: 'light' | 'dark'; allow?: boolean } = {},
): Promise<Camera> {
  const dir = mkdtempSync(join(tmpdir(), 'incipit-isbn-'))
  const video = join(dir, 'code.y4m')
  barcodeVideo(code, video, opts.turned)
  const browser = await playwright.chromium.launch({
    executablePath: installedChromium(),
    args: [
      ...(opts.allow === false ? ['--deny-permission-prompts'] : ['--use-fake-ui-for-media-stream']),
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${video}`,
    ],
  })
  const context = await browser.newContext({
    baseURL,
    locale: 'es-ES',
    viewport: { width: 412, height: 915 },
    colorScheme: opts.scheme ?? 'light',
    serviceWorkers: 'block',
  })
  if (opts.allow !== false) await context.grantPermissions(['camera'], { origin: baseURL })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()
  return {
    page,
    browser,
    close: async () => {
      await browser.close()
      rmSync(dir, { recursive: true, force: true })
    },
  }
}

async function check(page: Page, where: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['meta-viewport'])
    .analyze()
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
}

const scan = (page: Page) => page.getByRole('button', { name: 'Escanear código de barras' }).click()
const shot = async (page: Page, name: string) => {
  if (DIR) await page.screenshot({ path: `${DIR}/${name}.png` })
}
/** En claro y en oscuro (lo que sigue al tema). */
const shots = async (page: Page, name: string) => {
  if (!DIR) return
  await shot(page, `${name}-light`)
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot(page, `${name}-dark`)
  await page.emulateMedia({ colorScheme: 'light' })
}
const books = (page: Page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: Record<string, unknown>[] = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').getAll()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return all.filter((b) => !b.deleted)
  })

for (const scheme of ['light', 'dark'] as const) {
  test(`en Open Library: ficha previa con la edición escaneada, fijada; otra vez, a la ficha (${scheme})`, async ({ playwright, baseURL }) => {
    // Dune, edición de Debolsillo.
    const c = await camera(playwright, baseURL!, '9788466353779', { scheme })
    const { page } = c
    await mockOpenLibrary(page)
    await page.goto('/buscar')
    await check(page, 'buscar con el botón del escáner')
    await scan(page)
    await expect(page.getByRole('heading', { name: 'Es este' })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(0)
    await expect(page.locator('.hit-preview')).toContainText('Debolsillo, 2019')
    // Con su género, como al buscarlo por título.
    await expect(page.locator('.hit-genres')).toContainText('Ciencia ficción')
    await expect(page.getByText('Es la edición que has escaneado')).toBeVisible()
    await check(page, 'ficha previa del escaneo')
    await shot(page, `1-escaneado-${scheme}`)
    await page.getByRole('button', { name: 'Pendiente', exact: true }).click()
    await expect(page.getByText('Añadido a Pendiente')).toBeVisible()
    await expect.poll(async () => (await books(page))[0]).toMatchObject({
      workId: 'OL2W',
      editionId: 'OL21M',
      editionPinned: true,
      isbn: '9788466353779',
      publisher: 'Debolsillo',
    })
    // El mismo código, ya en la biblioteca: a su ficha.
    await scan(page)
    await expect(page.getByRole('heading', { level: 1, name: 'Dune' })).toBeVisible({ timeout: 15_000 })
    await expect(page).toHaveURL(/\/libro\//)
    await c.close()
  })
}

test('el código girado también se lee; se queda la edición escaneada aunque no sea la principal', async ({ playwright, baseURL }) => {
  // «Dune (edición ilustrada)», que la app nunca elegiría sola.
  const c = await camera(playwright, baseURL!, '9788418037009', { turned: true })
  const { page } = c
  await mockOpenLibrary(page)
  await page.goto('/buscar')
  await scan(page)
  await expect(page.locator('.hit-preview')).toContainText('Nova, 2021', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Leído', exact: true }).click()
  await expect.poll(async () => (await books(page))[0]).toMatchObject({ editionId: 'OL22M', editionPinned: true })
  await c.close()
})

test('solo en la BNE: alta con sus datos; lo escrito no se pierde al volver atrás; se guarda con su ISBN', async ({ playwright, baseURL }) => {
  const c = await camera(playwright, baseURL!, '9788400000011')
  const { page } = c
  await mockOpenLibrary(page)
  await page.goto('/buscar')
  await scan(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Añadir a mano' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText('Estos son los datos de la Biblioteca Nacional')).toBeVisible()
  await expect(page.getByLabel('Título')).toHaveValue('La casa vacía')
  await expect(page.getByLabel(/^Autor/)).toHaveValue('Inés Vidal')
  await expect(page.getByLabel('Páginas')).toHaveValue('312')
  await expect(page.getByLabel('ISBN')).toHaveValue('9788400000011')
  await check(page, 'alta con datos de la BNE')
  await shots(page, '2-alta-bne')
  await page.getByLabel('Saga').fill('Mi saga')
  await page.getByRole('button', { name: '← Buscar' }).click()
  await expect(page).toHaveURL(/\/buscar/)
  await scan(page)
  await expect(page.getByLabel('Saga')).toHaveValue('Mi saga', { timeout: 15_000 })
  await page.reload()
  await expect(page.getByLabel('Saga')).toHaveValue('Mi saga')
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'La casa vacía' })).toBeVisible()
  expect((await books(page))[0]).toMatchObject({ isbn: '9788400000011', authors: ['Inés Vidal'], pages: 312 })
  await c.close()
})

test('en ningún sitio (un 979-13, que es de España): alta con solo el ISBN', async ({ playwright, baseURL }) => {
  const c = await camera(playwright, baseURL!, '9791380000018')
  const { page } = c
  const log = await mockOpenLibrary(page)
  await page.goto('/buscar')
  await scan(page)
  await expect(page.getByText('No lo hemos encontrado en ningún catálogo.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByLabel('ISBN')).toHaveValue('9791380000018')
  await expect(page.getByLabel('Título')).toHaveValue('')
  expect(log.urls).toContain('bne 9791380000018')
  await c.close()
})

test('un código que no es de libro se dice y se sigue leyendo; al cancelar se apaga la cámara', async ({ playwright, baseURL }) => {
  const c = await camera(playwright, baseURL!, '8412345678905')
  const { page } = c
  const log = await mockOpenLibrary(page)
  // Qué se le pide a la cámara: mucha resolución, sin exigirla.
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (c) => {
      ;(window as unknown as { asked: unknown }).asked = c
      return original(c)
    }
  })
  await page.goto('/buscar')
  await scan(page)
  const dialog = page.getByRole('dialog', { name: 'Escanear código de barras' })
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { asked?: MediaStreamConstraints }).asked?.video))
    .toEqual({ facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } })
  await expect(dialog.getByText('Ese código no es de un libro.')).toBeVisible({ timeout: 15_000 })
  await shot(page, '3-no-es-un-libro')
  await check(page, 'escáner')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(0)
  expect(log.urls.filter((u) => u.startsWith('/isbn') || u.startsWith('bne'))).toEqual([])
  await c.close()
})

test('si el detector del navegador falla, se lee con ZXing; si Open Library falla, se reintenta', async ({ playwright, baseURL }) => {
  const c = await camera(playwright, baseURL!, '9788466353779')
  const { page } = c
  await page.addInitScript(() => {
    ;(window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = class {
      static getSupportedFormats = async () => ['ean_13']
      detect = async () => {
        throw new Error('Barcode detection service unavailable')
      }
    }
  })
  await mockOpenLibrary(page)
  let fail = true
  await page.route('https://openlibrary.org/isbn/**', (route) =>
    fail ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' }) : route.fallback(),
  )
  await page.goto('/buscar')
  await scan(page)
  await expect(page.getByText('No se ha podido buscar el ISBN 9788466353779: el catálogo no responde.')).toBeVisible({ timeout: 20_000 })
  await expect(page.getByRole('button', { name: 'Añadir a mano' }).first()).toBeVisible()
  await shots(page, '4-fallo')
  fail = false
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(page.getByRole('heading', { name: 'Es este' })).toBeVisible({ timeout: 15_000 })
  await c.close()
})

test('sin permiso de cámara: se dice y se puede escribir el ISBN', async ({ playwright, baseURL }) => {
  const c = await camera(playwright, baseURL!, '9788466353779', { allow: false })
  const { page } = c
  await mockOpenLibrary(page)
  await page.goto('/buscar')
  await scan(page)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('No se puede usar la cámara.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'ISBN' }).fill('123')
  await dialog.getByRole('button', { name: 'Buscar' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Ese ISBN no está bien escrito.')
  await check(page, 'escáner sin cámara')
  await shot(page, '5-sin-camara')
  // En 10 cifras también.
  await dialog.getByRole('textbox', { name: 'ISBN' }).fill('84-663-5377-1')
  await dialog.getByRole('button', { name: 'Buscar' }).click()
  await expect(page.getByRole('heading', { name: 'Es este' })).toBeVisible({ timeout: 15_000 })
  await c.close()
})
