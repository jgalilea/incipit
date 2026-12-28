/**
 * Rendimiento con una biblioteca grande: 1.000 libros y 1.400 lecturas, con
 * la CPU 4 veces más lenta (un móvil normal). Mide cuánto tarda en pintarse
 * cada pantalla y falla si alguna se pasa del presupuesto.
 */
import { expect, test, type Page } from '@playwright/test'
import { syntheticBackup } from './biblioteca'
import { mockOpenLibrary } from './catalog'

const N = 1000
/**
 * Las máquinas de GitHub son más lentas y su velocidad varía mucho (la imagen, de 8 a 18 s): allí, el doble de
 * tiempo. En local, los presupuestos de siempre.
 */
const SLOW = process.env.CI ? 2 : 1

async function timed(label: string, base: number, act: () => Promise<unknown>) {
  const budget = base * SLOW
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
  test.setTimeout(120_000 * SLOW)
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(syntheticBackup(N))) })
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
    await expect(page.locator('img.export-preview')).toBeVisible({ timeout: 15_000 * SLOW })
  })
})

test('lista larga: se pinta por tandas al bajar y «atrás» vuelve al mismo libro', async ({ page }) => {
  test.setTimeout(90_000)
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(syntheticBackup(N))) })
  await expect(page.getByRole('status')).toContainText('Copia importada', { timeout: 30_000 })
  await page.goto('/estante/leidos')
  await page.getByRole('group', { name: 'Ordenar' }).getByRole('button', { name: 'Título' }).click()
  const items = page.locator('.book-item')
  await expect(items).toHaveCount(60)
  // Al bajar llegan más, hasta el final.
  for (let i = 0; i < 20 && (await items.count()) < 650; i++) await page.mouse.wheel(0, 20_000)
  await expect.poll(() => items.count()).toBeGreaterThan(600)
  // Las filas lejos de la pantalla no se maquetan, pero ocupan lo mismo (la barra de desplazamiento no salta).
  const rows = await page.evaluate(() => {
    const all = [...document.querySelectorAll('.book-item')]
    const drawn = (e: Element) => e.firstElementChild!.checkVisibility({ contentVisibilityAuto: true })
    const onScreen = all.find((e) => e.getBoundingClientRect().top > 0)!
    return { onScreen: drawn(onScreen), first: drawn(all[0]!), heights: [...new Set(all.map((e) => e.getBoundingClientRect().height))] }
  })
  expect(rows).toEqual({ first: false, onScreen: true, heights: [86] })
  // Abrir uno de muy abajo y volver: está otra vez en pantalla.
  const target = items.nth(500)
  // `textContent`, no `innerText`: de una fila que aún no se ha maquetado, `innerText` da una cadena vacía.
  const title = (await target.locator('b').textContent())!
  expect(title).toMatch(/^Libro número \d+/)
  await target.scrollIntoViewIfNeeded()
  await target.click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.book-item').filter({ hasText: title }).first()).toBeInViewport()
})
