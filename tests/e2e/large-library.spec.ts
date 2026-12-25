/**
 * Rendimiento con una biblioteca grande: 1.000 libros y 1.400 lecturas, con
 * la CPU 4 veces más lenta (un móvil normal). Mide cuánto tarda en pintarse
 * cada pantalla y falla si alguna se pasa del presupuesto.
 */
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

const N = 1000

function backup() {
  const books = []
  const readings = []
  const sagas = ['El archivo de las tormentas', 'Nacidos de la bruma', 'Canción de hielo y fuego', undefined, undefined]
  for (let i = 0; i < N; i++) {
    const status = i % 10 === 0 ? 'reading' : i % 7 === 0 ? 'toRead' : i % 13 === 0 ? 'abandoned' : 'read'
    books.push({
      id: `b${i}`,
      updatedAt: 1,
      deleted: 0,
      editionPinned: false,
      language: 'es',
      title: `Libro número ${i} de la prueba`,
      authors: [`Autora ${i % 120}`],
      pages: 150 + (i % 600),
      coverId: i % 3 === 0 ? undefined : 10000 + i,
      status,
      rating: i % 11,
      notes: '',
      progressUnit: null,
      addedAt: '2015-01-01',
      source: 'manual',
      series: sagas[i % 5],
      seriesIndex: sagas[i % 5] ? String((i % 9) + 1) : undefined,
      countries: [['España', 'Reino Unido', 'Estados Unidos', 'México'][i % 4]],
      enrichedAt: 1,
      originalYear: 1900 + (i % 125),
      genres: { ids: [['fantasy', 'scifi', 'crime', 'essay', 'youngAdult'][i % 5]], source: 'auto' },
    })
    const year = 2015 + (i % 12)
    const month = String((i % 12) + 1).padStart(2, '0')
    if (status === 'read' || status === 'abandoned')
      readings.push({
        id: `r${i}`,
        bookId: `b${i}`,
        start: `${year}-${month}-01`,
        end: `${year}-${month}-20`,
        result: status === 'read' ? 'finished' : 'abandoned',
        progress: [],
        updatedAt: 1,
        deleted: 0,
      })
    if (status === 'reading')
      readings.push({ id: `r${i}`, bookId: `b${i}`, start: '2026-12-01', result: 'ongoing', progress: [], updatedAt: 1, deleted: 0 })
    // Algunas relecturas.
    if (i % 5 === 0 && status === 'read')
      readings.push({
        id: `rr${i}`,
        bookId: `b${i}`,
        start: '2012-03-01',
        end: '2012-03-15',
        result: 'finished',
        progress: [],
        updatedAt: 1,
        deleted: 0,
      })
  }
  return { format: 'incipit-backup', version: 2, exportedAt: '2026-12-21T10:00:00Z', books, readings }
}

async function timed(label: string, budget: number, act: () => Promise<unknown>) {
  const t0 = Date.now()
  await act()
  const ms = Date.now() - t0
  console.log(`${label.padEnd(40)} ${String(ms).padStart(5)} ms  (presupuesto ${budget})`)
  expect(ms, label).toBeLessThan(budget)
}

async function throttle(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
}

test('biblioteca de 1.000 libros: cada pantalla se pinta a tiempo', async ({ page }) => {
  test.setTimeout(120_000)
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup())) })
  await expect(page.getByRole('status')).toContainText('Copia importada', { timeout: 30_000 })
  await throttle(page)

  await timed('Biblioteca (arranque en frío)', 3000, async () => {
    await page.goto('/')
    await expect(page.locator('.shelf-row').filter({ hasText: 'Leídos' })).toContainText(/\d{3}/)
  })
  await timed('Estante «Leídos»', 2500, async () => {
    await page.locator('.shelf-row').filter({ hasText: 'Leídos' }).click()
    await expect(page.locator('.book-item').first()).toBeVisible()
  })
  await timed('Estante: filtrar «número 99»', 1500, async () => {
    await page.getByLabel(/Filtrar|Buscar en el estante|Título, autor o saga/).fill('número 99')
    await expect(page.locator('.book-item')).toHaveCount(9) // 99 y 990–999 que están en «Leídos»
  })
  await page.getByLabel(/Filtrar|Buscar en el estante|Título, autor o saga/).fill('')
  await timed('Estante: ordenar por nota', 1500, async () => {
    await page.getByRole('group', { name: 'Ordenar' }).getByRole('button', { name: 'Nota' }).click()
    await expect(page.locator('.book-item').first()).toContainText('10')
  })
  await timed('Estante: vista en cuadrícula', 2000, async () => {
    await page.getByRole('button', { name: 'Ver en cuadrícula' }).click()
    await expect(page.locator('.shelf-grid li').first()).toBeVisible()
  })
  await page.getByRole('button', { name: 'Ver en lista' }).click()
  await timed('Resumen (año)', 2500, async () => {
    await page.getByRole('link', { name: 'Resumen' }).click()
    await expect(page.locator('.summary-hero')).toBeVisible()
  })
  await timed('Resumen: «Siempre» (12 años)', 2000, async () => {
    await page.getByRole('button', { name: 'Siempre', exact: true }).click()
    await expect(page.getByRole('heading', { name: /Páginas por año/ })).toBeVisible()
  })
  // Estadísticas, con 12 años y todas sus barras; comparar y abrir la barra más larga.
  const view = page.getByRole('group', { name: 'Vista' })
  await timed('Estadísticas: «Siempre»', 2500, async () => {
    await view.getByRole('button', { name: 'Estadísticas' }).click()
    await expect(page.locator('.insights .pace-grid')).toBeVisible()
  })
  await timed('Estadísticas: abrir la barra de ficción', 2500, async () => {
    await page.locator('.insights').getByRole('button', { name: /^Ficción \d/ }).click()
    await expect(page.locator('.insights .book-bars-list li').first()).toBeVisible()
  })
  await timed('Estadísticas: año, comparando', 2500, async () => {
    await page.getByRole('button', { name: 'Año', exact: true }).click()
    await page.getByRole('checkbox', { name: /Comparar con/ }).check()
    await expect(page.locator('.insights .book-bars em').first()).toBeAttached()
  })
  await view.getByRole('button', { name: 'Resumen' }).click()
  await page.getByRole('button', { name: 'Siempre', exact: true }).click()
  await timed('Resumen: imagen «Completa» 9:16', 15000, async () => {
    await page.getByRole('button', { name: 'Crear la imagen' }).click()
    await expect(page.locator('img.export-preview')).toBeVisible({ timeout: 15_000 })
  })
})

test('lista larga: se pinta por tandas al bajar y «atrás» vuelve al mismo libro', async ({ page }) => {
  test.setTimeout(90_000)
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup())) })
  await expect(page.getByRole('status')).toContainText('Copia importada', { timeout: 30_000 })
  await page.goto('/estante/leidos')
  await page.getByRole('group', { name: 'Ordenar' }).getByRole('button', { name: 'Título' }).click()
  const items = page.locator('.book-item')
  await expect(items).toHaveCount(60)
  // Al bajar llegan más, hasta el final.
  for (let i = 0; i < 20 && (await items.count()) < 650; i++) await page.mouse.wheel(0, 20_000)
  await expect.poll(() => items.count()).toBeGreaterThan(600)
  // Abrir uno de muy abajo y volver: está otra vez en pantalla.
  const target = items.nth(500)
  const title = await target.locator('b').innerText()
  await target.scrollIntoViewIfNeeded()
  await target.click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.book-item').filter({ hasText: title }).first()).toBeInViewport()
})
