/**
 * Android congela las pestañas al cambiar de app. Lo que vio el usuario el
 * 23-12-2026: después, «Sincronizar ahora» no hacía nada y desvincular se
 * quedaba a medias (el servidor sí borró la sesión). Aquí se congela la
 * página (CDP Page.setWebLifecycleState) en mitad de cada cosa y se comprueba
 * que todo sigue respondiendo, con el service worker activo como en producción.
 */
import { expect, test, type Page } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

async function freeze(page: Page, ms: number) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
  await new Promise((r) => setTimeout(r, ms))
  await cdp.send('Page.setWebLifecycleState', { state: 'active' })
  await cdp.detach()
}

test('tras congelar la pestaña, «Sincronizar ahora» y desvincular siguen funcionando', async ({ browser, baseURL }) => {
  const context = await browser.newContext({
    baseURL,
    locale: 'es-ES',
    serviceWorkers: 'allow',
    extraHTTPHeaders: { 'CF-Connecting-IP': `203.0.113.${Math.floor(Math.random() * 250) + 1}` },
  })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()
  const requests: string[] = []
  page.on('request', (r) => r.url().includes('/api/') && requests.push(`${r.method()} ${new URL(r.url()).pathname}`))
  const log: string[] = []
  page.on('console', (m) => log.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`))

  await page.goto('/nuevo')
  await page.getByLabel('Título').fill('Uno')
  await page.getByLabel(/^Autor/).fill('Autora')
  await page.getByRole('button', { name: 'Leyendo', exact: true }).click()
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Uno' })).toBeVisible()

  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })

  // Congelar justo al pulsar «Sincronizar ahora», varias veces.
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Sincronizar ahora' }).click()
    await freeze(page, 1500)
  }
  await page.waitForTimeout(500)
  const before = requests.filter((r) => r === 'POST /api/sync').length
  await page.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await expect.poll(() => requests.filter((r) => r === 'POST /api/sync').length, { timeout: 5000 }).toBeGreaterThan(before)
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })

  // Congelar en mitad de desvincular.
  await page.getByRole('button', { name: 'Desvincular este dispositivo' }).click()
  await page.getByRole('button', { name: 'Desvincular y dejar los libros aquí' }).click()
  await freeze(page, 1500)
  await expect(page.getByRole('button', { name: 'Activar la sincronización' })).toBeVisible({ timeout: 10_000 })
  console.log(requests.join('\n'))
  if (log.length) console.log(log.join('\n'))
  await context.close()
})
