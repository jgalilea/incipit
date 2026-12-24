/**
 * El QR de vincular mira cada pocos segundos si otro dispositivo lo usó, pero
 * solo mientras se ve y no ha caducado: cada consulta cuenta en los límites
 * diarios de D1 (lo vio la revisión independiente del 23-12-2026: seguía
 * consultando sin fin después de caducar). Con el reloj simulado de Playwright.
 */
import { expect, test, type Page } from '@playwright/test'

const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

test('el QR consulta mientras se ve; oculto o caducado, no', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'CF-Connecting-IP': `203.0.113.${Math.floor(Math.random() * 250) + 1}` })
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await page.clock.install()
  let polls = 0
  page.on('request', (r) => {
    if (r.method() === 'GET' && new URL(r.url()).pathname === '/api/devices') polls++
  })
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  await page.getByRole('button', { name: 'Mostrar QR' }).click()
  await expect(page.getByTestId('link-code')).toBeVisible()

  // A la vista: cada 4 s.
  const start = polls
  await page.clock.runFor(12_500)
  await expect.poll(() => polls - start).toBeGreaterThanOrEqual(2)
  // Nadie lo ha usado: no anuncia ningún dispositivo (antes, abrirlo pronto daba un falso «vinculado»).
  await expect(page.getByText(/vinculado\.$/)).toHaveCount(0)

  // Oculta: no consulta.
  await setVisibility(page, 'hidden')
  await page.clock.runFor(1000)
  const hidden = polls
  await page.clock.runFor(30_000)
  expect(polls).toBe(hidden)

  // A la vista otra vez: vuelve a consultar.
  await setVisibility(page, 'visible')
  await page.clock.runFor(8_500)
  await expect.poll(() => polls).toBeGreaterThan(hidden)

  // Caducado (10 minutos): lo dice y deja de consultar.
  await page.clock.runFor(10 * 60_000)
  await expect(page.getByText('El código ha caducado.')).toBeVisible()
  const expired = polls
  await page.clock.runFor(2 * 60_000)
  expect(polls).toBe(expired)
})
