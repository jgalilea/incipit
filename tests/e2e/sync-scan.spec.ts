/**
 * El lector de QR dentro de la app, con una cámara de verdad simulada: Chromium
 * usa como cámara un vídeo (Y4M) con el QR que enseña el otro dispositivo. En
 * Linux no hay BarcodeDetector, así que esto prueba la lectura con jsQR.
 */
import { expect, test } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encode } from 'uqr'
import { installedChromium } from '../../playwright.config'

/** Vídeo Y4M (YUV 4:2:0) de un QR negro sobre blanco, centrado, durante unos fotogramas. */
function qrVideo(text: string, path: string): void {
  const W = 640
  const H = 480
  const { data, size } = encode(text, { ecc: 'M', border: 4 })
  const cell = Math.floor(400 / size)
  const x0 = Math.floor((W - size * cell) / 2)
  const y0 = Math.floor((H - size * cell) / 2)
  const y = Buffer.alloc(W * H, 235)
  for (let r = 0; r < size; r++)
    for (let c = 0; c < size; c++)
      if (data[r]![c]) for (let dy = 0; dy < cell; dy++) y.fill(16, (y0 + r * cell + dy) * W + x0 + c * cell, (y0 + r * cell + dy) * W + x0 + (c + 1) * cell)
  const uv = Buffer.alloc((W / 2) * (H / 2), 128)
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, uv, uv])
  writeFileSync(path, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: 10 }, () => frame)]))
}

test('escanear el QR con la cámara de la app vincula el dispositivo', async ({ playwright, baseURL }) => {
  const address = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  // El otro dispositivo activa la sincronización y pide un código (por la API, más rápido).
  const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL!, 'CF-Connecting-IP': address } })
  expect((await api.post('/api/account', { data: { device: 'iPhone · Safari' } })).status()).toBe(200)
  const { code } = (await (await api.post('/api/link', { data: {} })).json()) as { code: string }

  // El QR lleva el enlace con el código, como el que dibuja la app.
  const dir = mkdtempSync(join(tmpdir(), 'incipit-qr-'))
  const video = join(dir, 'qr.y4m')
  qrVideo(`${baseURL}/vincular#${code}`, video)

  const browser = await playwright.chromium.launch({
    executablePath: installedChromium(),
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`],
  })
  const context = await browser.newContext({ baseURL, locale: 'es-ES', extraHTTPHeaders: { 'CF-Connecting-IP': address } })
  await context.grantPermissions(['camera'], { origin: baseURL })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()

  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await page.getByRole('button', { name: 'Escanear QR' }).click()
  await expect(page.getByRole('dialog', { name: 'Escanear QR' })).toBeVisible()
  await expect(page.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible({ timeout: 15_000 })
  // La cámara se apaga al salir del lector.
  await expect(page.getByRole('dialog', { name: 'Escanear QR' })).toHaveCount(0)
  expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(0)

  await browser.close()
  await api.dispose()
  rmSync(dir, { recursive: true, force: true })
})

test('el lector es un diálogo de verdad: el foco va dentro, Escape lo cierra y el foco vuelve', async ({ playwright, baseURL }) => {
  // Una cámara que solo ve gris (ningún QR).
  const dir = mkdtempSync(join(tmpdir(), 'incipit-qr-'))
  const video = join(dir, 'gris.y4m')
  const W = 320
  const H = 240
  const frame = Buffer.concat([Buffer.from('FRAME\n'), Buffer.alloc(W * H, 128), Buffer.alloc((W / 2) * (H / 2) * 2, 128)])
  writeFileSync(video, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), ...Array.from({ length: 5 }, () => frame)]))
  const browser = await playwright.chromium.launch({
    executablePath: installedChromium(),
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`],
  })
  const context = await browser.newContext({ baseURL, locale: 'es-ES' })
  await context.grantPermissions(['camera'], { origin: baseURL })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  const open = page.getByRole('button', { name: 'Escanear QR' })
  await open.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Escanear QR' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(open).toBeFocused()
  expect(await page.evaluate(() => document.querySelectorAll('video').length)).toBe(0)
  await browser.close()
  rmSync(dir, { recursive: true, force: true })
})
