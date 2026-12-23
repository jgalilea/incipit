import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))

async function importLibrary(page: Page, date: string) {
  await page.clock.setFixedTime(new Date(date))
  await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })
}

test('resumen por periodos y la imagen en las cuatro plantillas y los tres formatos', async ({ page }) => {
  await importLibrary(page, '2026-12-21T10:00:00+01:00')
  await page.getByRole('link', { name: 'Resumen' }).click()

  // 2026: La sombra del viento, terminada el 14-01-2026 (relectura).
  await expect(page.locator('.summary-hero')).toContainText('1')
  await expect(page.locator('.facts')).toContainText('Relecturas1')
  // Se ve qué países cuentan (el de Zafón, del Wikidata simulado).
  await expect(page.locator('.summary-countries')).toContainText('España')
  // Año anterior: 2025 tiene Dune (06-2025).
  await page.getByRole('button', { name: 'Periodo anterior' }).click()
  await expect(page.locator('.period-step b')).toHaveText('2025')
  await expect(page.locator('.summary-hero')).toContainText('1')
  await expect(page.getByRole('button', { name: 'Periodo siguiente' })).toBeEnabled()
  await page.getByRole('button', { name: 'Periodo siguiente' }).click()
  await expect(page.getByRole('button', { name: 'Periodo siguiente' })).toBeDisabled()
  // Desde siempre: los dos (Dune tiene además una lectura de 2020).
  await page.getByRole('button', { name: 'Siempre', exact: true }).click()
  await expect(page.locator('.summary-hero')).toContainText('2')
  await expect(page.getByRole('heading', { name: /Páginas por año/ })).toBeVisible()
  // Estaciones: hoy (21-12-2026) es invierno 2026–27; la anterior, otoño 2026.
  await page.getByRole('button', { name: 'Estación', exact: true }).click()
  await expect(page.locator('.period-step b')).toHaveText('Invierno 2026–27')
  await expect(page.getByRole('button', { name: 'Periodo siguiente' })).toBeDisabled()
  await page.getByRole('button', { name: 'Periodo anterior' }).click()
  await expect(page.locator('.period-step b')).toHaveText('Otoño 2026')
  // Un mes sin lecturas.
  await page.getByRole('button', { name: 'Mes', exact: true }).click()
  await expect(page.getByText('No terminaste ningún libro en este periodo.')).toBeVisible()
  // Fechas: de enero a marzo de 2026.
  await page.getByRole('button', { name: 'Fechas', exact: true }).click()
  await page.getByLabel('Hasta').fill('2026-03-31')
  await expect(page.locator('.summary-hero')).toContainText('1')

  // Cambiar de periodo no mueve lo de abajo: todos ocupan lo mismo (también «Siempre»).
  const top = () =>
    page
      .locator('.summary-hero, .summary .empty')
      .first()
      .evaluate((e) => Math.round(e.getBoundingClientRect().top + scrollY))
  const tops = []
  for (const k of ['Año', 'Mes', 'Estación', 'Fechas', 'Siempre']) {
    await page.getByRole('button', { name: k, exact: true }).click()
    tops.push(await top())
  }
  expect(new Set(tops).size, `posiciones: ${tops.join(', ')}`).toBe(1)
  await expect(page.locator('.period-all')).toContainText('Desde el')

  await page.getByRole('button', { name: 'Año', exact: true }).click()
  for (const template of ['Completa', 'Tipográfica', 'Muro', 'Calendario']) {
    await page.getByRole('group', { name: 'Plantilla' }).getByRole('button', { name: template }).click()
    for (const [label, size] of [
      ['9:16', '2160x3840'],
      ['4:5', '2160x2700'],
      ['1:1', '2160x2160'],
    ] as const) {
      await page.getByRole('group', { name: 'Formato' }).getByRole('button', { name: label }).click()
      await page.getByRole('button', { name: 'Crear la imagen' }).click()
      const img = page.locator('img.export-preview')
      await expect(img).toBeVisible({ timeout: 40_000 })
      expect(await img.evaluate((i: HTMLImageElement) => `${i.naturalWidth}x${i.naturalHeight}`), `${template} ${label}`).toBe(size)
    }
  }
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Descargar' }).dispatchEvent('click'),
  ])
  expect(download.suggestedFilename()).toBe('incipit-2026-cal-1x1.png')
})

test('muchos favoritos empatados no ensanchan la página', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  const books = Array.from({ length: 30 }, (_, i) => ({
    id: `b${i}`,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title: `Libro ${i}`,
    authors: ['X'],
    pages: 100,
    status: 'read',
    rating: 9,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'manual',
  }))
  const readings = books.map((b) => ({
    id: `r${b.id}`,
    bookId: b.id,
    start: '2026-03-01',
    end: '2026-03-02',
    result: 'finished',
    progress: [],
    updatedAt: 1,
    deleted: 0,
  }))
  const backup = { format: 'incipit-backup', version: 2, exportedAt: '2026-12-21T10:00:00Z', books, readings }
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.getByRole('link', { name: 'Resumen' }).click()
  await expect(page.locator('.favorite-pick li')).toHaveCount(30)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('el aviso del resumen sale en diciembre y no en junio', async ({ page }) => {
  await importLibrary(page, '2026-12-21T10:00:00+01:00')
  await page.goto('/')
  const notice = page.getByRole('link', { name: /Tu año en libros/ })
  await expect(notice).toContainText('Ya disponible · 2026')
  await expect(notice).toContainText('Se completa el 31 de diciembre')
  await notice.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Resumen' })).toBeVisible()
  await expect(page.locator('.period-step b')).toHaveText('2026')
})

test('sin aviso fuera de temporada', async ({ page }) => {
  await importLibrary(page, '2026-06-15T10:00:00+02:00')
  await page.goto('/')
  await expect(page.locator('.now-row')).toBeVisible()
  await expect(page.getByRole('link', { name: /Tu año en libros/ })).toHaveCount(0)
})
