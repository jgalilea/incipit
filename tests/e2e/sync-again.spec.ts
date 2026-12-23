/**
 * Lo que hizo el usuario al probar la fase 3 (23-12-2026): activar, desvincular
 * dejando los libros y volver a activar. La segunda vez el estado se quedaba en
 * «Sincronizando…» aunque los libros sí se habían subido.
 */
import { expect, test, type Page } from '@playwright/test'

async function addManual(page: Page, title: string) {
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill(title)
  await page.getByLabel(/^Autor/).fill('Autora')
  await page.getByRole('button', { name: 'Leyendo', exact: true }).click()
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}

async function activate(page: Page) {
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  // No dice «guárdala» como si luego no se pudiera ver: se ve en Ajustes, pero conviene tenerla fuera.
  await expect(page.getByText(/La verás también en Ajustes de este dispositivo/)).toBeVisible()
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
}

test('activar, desvincular dejando los libros y volver a activar: el estado acaba en «Sincronizado»', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, locale: 'es-ES', extraHTTPHeaders: { 'CF-Connecting-IP': `203.0.113.${Math.floor(Math.random() * 250) + 1}` } })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()
  const log: string[] = []
  page.on('console', (m) => log.push(`${m.type()}: ${m.text()}`))
  page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`))

  for (const t of ['Uno', 'Dos', 'Tres']) await addManual(page, t)
  await page.goto('/ajustes/sincronizar')
  await activate(page)
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })

  // Ver u ocultar la clave no cambia el alto de la caja (antes pasaba de una línea a dos).
  const box = page.getByTestId('sync-key')
  const hidden = (await box.boundingBox())!.height
  await page.getByRole('button', { name: 'Ver', exact: true }).click()
  await expect(box).not.toHaveClass(/masked/)
  expect((await box.boundingBox())!.height).toBe(hidden)
  await page.getByRole('button', { name: 'Ocultar', exact: true }).click()
  expect((await box.boundingBox())!.height).toBe(hidden)

  // Un cambio local (progreso) justo antes de desvincular, como al usar la app.
  await page.goto('/')
  await page.locator('.now-row').first().getByRole('button', { name: 'Anotar por dónde vas' }).click()
  await page.locator('.now-row').first().getByRole('spinbutton', { name: 'Porcentaje' }).fill('30')
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Desvincular este dispositivo' }).click()
  await page.getByRole('button', { name: 'Desvincular y dejar los libros aquí' }).click()
  await expect(page.getByRole('button', { name: 'Activar la sincronización' })).toBeVisible()

  // Volver a activar (cuenta nueva).
  await activate(page)
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })
  await page.waitForTimeout(3000)
  await expect(page.locator('.sync-status')).toContainText('Sincronizado')
  const info = await page.evaluate(async () => (await (await fetch('/api/account')).json()) as { records: number })
  expect(info.records).toBe(6) // 3 libros y 3 lecturas (sin tocar los ajustes no hay registro de ajustes)
  // Y al volver a abrir la app, también (con la última vez debajo mientras sincroniza).
  await page.reload()
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })
  await expect(page.getByRole('button', { name: 'Sincronizar ahora' })).toBeVisible()
  if (log.some((l) => l.startsWith('pageerror'))) console.log(log.join('\n'))
  await context.close()
})
