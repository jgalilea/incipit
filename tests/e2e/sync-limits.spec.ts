/**
 * Mensajes cuando la sincronización choca con un límite (pedido por el usuario
 * el 23-12-2026): qué pasa, que lo tuyo sigue en el dispositivo y cuándo se
 * reintenta. Las respuestas del servidor se simulan.
 */
import { expect, test } from '@playwright/test'

const cases = [
  { name: 'límite diario de D1', status: 503, body: '{"error":"dailyLimit"}', line: /límite de hoy.*a partir de las 01:00/, row: 'Límite diario' },
  { name: 'límite diario de Workers (error 1027 de Cloudflare)', status: 429, body: '<html>Error 1027</html>', line: /límite de hoy/, row: 'Límite diario' },
  { name: 'servidor lleno', status: 507, body: '{"error":"serverFull"}', line: /está lleno/, row: 'Servidor lleno' },
  { name: 'cuenta sin espacio', status: 403, body: '{"error":"quota"}', line: /límite por cuenta/, row: 'Sin espacio' },
  { name: 'demasiadas peticiones', status: 429, body: '{"error":"tooMany"}', line: /Demasiadas sincronizaciones seguidas/, row: 'Con problemas' },
]

test('cada límite del servidor tiene su mensaje', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'CF-Connecting-IP': `203.0.113.${Math.floor(Math.random() * 250) + 1}` })
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })

  for (const c of cases) {
    await page.unroute('**/api/sync')
    await page.route('**/api/sync', (route) => route.fulfill({ status: c.status, body: c.body, contentType: c.body.startsWith('{') ? 'application/json' : 'text/html' }))
    await page.goto('/ajustes/sincronizar')
    await page.locator('.sync-status').getByRole('button').click()
    await expect(page.locator('.sync-status'), c.name).toContainText(c.line)
    await expect(page.locator('.toast'), c.name).toContainText(c.line)
    await page.goto('/ajustes')
    await expect(page.getByRole('button', { name: /Sincronizar dispositivos/ }), c.name).toContainText(c.row)
  }
})
