import { expect, test } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))

test('resumen del año con la imagen para compartir en los tres formatos', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })

  await page.getByRole('link', { name: 'Resumen' }).click()
  await expect(page.locator('.summary-hero')).toContainText('1')
  // La sombra del viento, terminada el 14-01-2026.
  await expect(page.locator('.facts')).toContainText('Relecturas1')

  for (const [label, size] of [
    ['Historia 9:16', '2160x3840'],
    ['Publicación 4:5', '2160x2700'],
    ['Cuadrado 1:1', '2160x2160'],
  ] as const) {
    await page.getByRole('button', { name: label }).click()
    await page.getByRole('button', { name: 'Crear la imagen' }).click()
    const img = page.locator('img.export-preview')
    await expect(img).toBeVisible({ timeout: 40_000 })
    expect(await img.evaluate((i: HTMLImageElement) => `${i.naturalWidth}x${i.naturalHeight}`)).toBe(size)
  }
  // La descarga lleva un nombre con el año y el formato.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Descargar' }).dispatchEvent('click')])
  expect(download.suggestedFilename()).toBe('incipit-2026-1x1.png')
})
