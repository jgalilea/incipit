/**
 * Vídeo de demostración de la transición de las portadas y de la portada
 * tipográfica mientras carga la real. Solo con VIDEO=/carpeta.
 */
import { expect, test } from '@playwright/test'
import { copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.VIDEO
const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))
test.skip(!DIR, 'VIDEO=/carpeta para grabar')
test.use({ video: { mode: 'on', size: { width: 412, height: 839 } }, serviceWorkers: 'block' })

test('demostración', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })
  // Portadas lentas la primera vez, como Open Library; después, de la caché.
  const seen = new Set<string>()
  await page.route('https://covers.openlibrary.org/**', async (route) => {
    if (!seen.has(route.request().url())) {
      seen.add(route.request().url())
      await new Promise((r) => setTimeout(r, 1500))
    }
    await route.fallback()
  })
  await page.goto('/')
  await page.waitForTimeout(2500)
  const pause = () => page.waitForTimeout(1200)
  await page.locator('.cover-grid').getByRole('link').first().click()
  await pause()
  await page.getByRole('button', { name: '← Biblioteca' }).click()
  await pause()
  await page.locator('.now-row h3 a').first().click()
  await pause()
  await page.getByRole('button', { name: '← Biblioteca' }).click()
  await pause()
  await page.getByRole('link', { name: /Pendientes/ }).click()
  await pause()
  await page.locator('.book-item').nth(1).click()
  await pause()
  await page.getByRole('button', { name: '← Biblioteca' }).click()
  await pause()
  const video = page.video()
  await page.close()
  copyFileSync(await video!.path(), `${DIR}/transicion-portadas.webm`)
})
