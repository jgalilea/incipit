/**
 * El recorrido básico en los tres motores (Chromium, Firefox y WebKit con perfil de iPhone): abrir,
 * importar una copia, buscar y añadir, puntuar, Resumen e imagen, tema, el recordatorio de copia y
 * activar la sincronización. Nada de lo que hay aquí puede depender de CDP (solo lo tiene Chromium).
 */
import { expect, test, type Page } from '@playwright/test'
import { syntheticBackup } from './biblioteca'
import { mockOpenLibrary } from './catalog'

// Solo en local (playwright.config.ts): en CI un navegador que falta es un fallo.
test.skip(
  ({ browserName }) => (process.env.INCIPIT_MISSING_BROWSERS ?? '').split(' ').includes(browserName),
  'El navegador no está instalado o no arranca en este equipo',
)

const START = new Date('2026-12-21T10:00:00+01:00')

/** Errores de la página (excepciones sin capturar): en un motor nuevo son la primera pista. */
function pageErrors(page: Page): string[] {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  return errors
}

const persistCalls = (page: Page) => page.evaluate(() => (window as unknown as { persisted: number }).persisted)

test('recorrido básico', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = pageErrors(page)
  await page.clock.setFixedTime(START)
  // En local el Worker respeta CF-Connecting-IP: una IP por prueba para no chocar con el límite de altas.
  await page.context().setExtraHTTPHeaders({ 'CF-Connecting-IP': `198.51.100.${Math.floor(Math.random() * 250) + 1}` })
  // Se cuentan las peticiones de almacenamiento persistente sin hacerlas (Firefox abre un aviso).
  await page.addInitScript(() => {
    const w = window as unknown as { persisted: number }
    w.persisted = 0
    if (!navigator.storage) Object.defineProperty(navigator, 'storage', { value: {} })
    Object.defineProperty(navigator.storage, 'persist', { value: async () => (w.persisted++, true), configurable: true })
  })
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await mockOpenLibrary(page)

  // Abrir: en la primera visita, sin libros, no se pide nada al navegador.
  await page.goto('/')
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()
  expect(await persistCalls(page)).toBe(0)

  // Importar una copia (60 libros).
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(syntheticBackup(60))) })
  await expect(page.getByRole('status').filter({ hasText: 'Copia importada' })).toBeVisible({ timeout: 20_000 })
  await expect.poll(() => persistCalls(page)).toBeGreaterThan(0)

  // El estante, y volver de un libro al mismo sitio (filas fuera de pantalla con content-visibility).
  await page.goto('/estante/leidos')
  const row = page.locator('.book-item').nth(25)
  await row.scrollIntoViewIfNeeded()
  const before = await page.evaluate(() => scrollY)
  expect(before).toBeGreaterThan(500)
  await row.click()
  await expect(page.locator('.book-head')).toBeVisible()
  await page.goBack()
  await expect.poll(async () => Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(100)

  // Buscar, añadir y puntuar.
  await page.getByRole('link', { name: 'Buscar' }).click()
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('pedro paramo')
  await page.getByRole('button', { name: /Pedro Páramo/ }).click()
  // La sinopsis va encima de los botones: al llegar los baja, y un toque en ese momento cae fuera.
  await expect(page.locator('.hit-preview-synopsis')).toContainText('Vine a Comala')
  await page.getByRole('button', { name: 'Leído', exact: true }).click()
  await expect(page.locator('.hit-added')).toContainText('Añadido a Leído')
  await page.goto('/estante/leidos')
  await page.getByRole('link', { name: /Pedro Páramo/ }).click()
  const rating = page.getByRole('slider', { name: /Tu puntuación|Puntuación/ })
  await rating.focus()
  await rating.press('End')
  await expect(rating).toHaveAttribute('aria-valuenow', '10')
  // La cifra sale de la base de datos (el control se adelanta): sin esperarla, recargar puede cortar el guardado.
  await expect(page.locator('.book-rating-n')).toHaveText('10')
  await page.reload()
  await expect(rating).toHaveAttribute('aria-valuenow', '10')

  // Resumen: fechas (input date) y la imagen, que se puede descargar.
  await page.getByRole('link', { name: 'Resumen' }).click()
  await expect(page.locator('.summary-hero')).toBeVisible()
  await page.getByRole('button', { name: 'Fechas', exact: true }).click()
  await page.getByLabel('Desde').fill('2026-01-01')
  await page.getByLabel('Hasta').fill('2026-12-21')
  await expect(page.locator('.summary-hero')).toBeVisible()
  await page.getByRole('button', { name: 'Año', exact: true }).click()
  await page.getByRole('button', { name: 'Crear la imagen' }).click()
  const image = page.locator('img.export-preview')
  await expect(image).toBeVisible({ timeout: 40_000 })
  expect(await image.evaluate((i: HTMLImageElement) => `${i.naturalWidth}x${i.naturalHeight}`)).toBe('2160x3840')
  const [png] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Descargar' }).click()])
  expect(png.suggestedFilename()).toMatch(/^incipit-2026.*\.png$/)

  // Tema oscuro, y sigue tras recargar.
  await page.goto('/ajustes')
  await page.getByRole('group', { name: 'Tema' }).getByRole('button', { name: 'Oscuro' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(14, 14, 14)')

  // El recordatorio de copia, un mes después: guarda el JSON y confirma sin mover nada.
  // Restaurar en un dispositivo vacío contó como copia.
  await expect(page.getByText('Última copia en este dispositivo: hoy.')).toBeVisible()
  await page.clock.setFixedTime(new Date('2027-01-21T10:00:00+01:00'))
  await page.goto('/')
  const notice = page.getByRole('region', { name: 'Copia de seguridad' })
  await expect(notice).toContainText('Tus 61 libros solo están en este dispositivo. Última copia: hace 31 días.')
  const shelves = page.locator('.shelves')
  // Posición en la página, no en la ventana (al pulsar, la página puede desplazarse).
  const shelvesTop = () => shelves.evaluate((e) => Math.round(e.getBoundingClientRect().top + scrollY))
  const top = await shelvesTop()
  const [copy] = await Promise.all([page.waitForEvent('download'), notice.getByRole('button', { name: 'Guardar copia' }).click()])
  expect(copy.suggestedFilename()).toBe('incipit-2027-01-21.json')
  await expect(notice.getByText('Copia guardada en tus descargas.')).toBeFocused()
  expect(await shelvesTop()).toBe(top)

  // Activar la sincronización.
  await page.goto('/ajustes')
  await expect(page.getByText('Última copia en este dispositivo: hoy.')).toBeVisible()
  await page.getByRole('button', { name: /Sincronizar dispositivos/ }).click()
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 20_000 })

  expect(errors).toEqual([])
})
