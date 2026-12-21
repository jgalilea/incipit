import { expect, test } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

test.use({ serviceWorkers: 'allow' })

test('sin conexión: la app abre y funciona entera con el service worker', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill('Los asquerosos')
  await page.getByRole('button', { name: 'Leyendo' }).click()
  await page.getByRole('button', { name: 'Añadir' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Los asquerosos' })).toBeVisible()

  // Espera a que el service worker controle la página y termine la precarga.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await context.setOffline(true)
  await page.goto('/')
  await expect(page.locator('.now-row')).toContainText('Los asquerosos')
  // Pantallas cargadas bajo demanda también van sin red.
  await page.getByRole('link', { name: 'Resumen' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Resumen' })).toBeVisible()
  await page.goto('/ajustes')
  await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible()
  // Buscar avisa de que necesita conexión.
  await page.getByRole('link', { name: 'Buscar' }).click()
  await page.getByRole('searchbox').fill('dune')
  await expect(page.getByText(/Sin conexión: buscar libros nuevos necesita internet/)).toBeVisible()
})
