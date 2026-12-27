/**
 * «Leídos» por tandas en el Resumen y en la Biblioteca (fase 5): al bajar llegan todos y «atrás» vuelve
 * al mismo sitio.
 */
import { expect, test, type Page } from '@playwright/test'
import { syntheticBackup } from './biblioteca'
import { mockOpenLibrary } from './catalog'

/** 400 libros; las lecturas terminadas, unas este año y otras el anterior. */
async function load(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  const backup = syntheticBackup(400)
  backup.readings.forEach((r, i) => {
    if (r.result !== 'finished') return
    const year = i % 2 ? 2026 : 2025
    r.start = `${year}-03-01`
    r.end = `${year}-03-20`
  })
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
  await expect(page.getByRole('status')).toContainText('Copia importada', { timeout: 30_000 })
}

const scrollToEnd = async (page: Page) => {
  const loaded = () => page.locator('.list-sentinel').count()
  for (let i = 0; i < 30 && (await loaded()); i++) {
    await page.mouse.wheel(0, 20_000)
    await page.waitForTimeout(100)
  }
}

/** Abre la portada número `n`, vuelve y comprueba que se está en el mismo sitio. */
async function openAndReturn(page: Page, selector: string, n: number) {
  const target = page.locator(selector).nth(n)
  // El nombre del enlace es «título, autor»: la ficha se titula solo con el título.
  const title = (await target.getAttribute('aria-label'))!.split(', ')[0]!
  await target.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => scrollY)
  await target.click()
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible()
  await page.goBack()
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y - 100)
  await expect(page.locator(selector).nth(n)).toBeInViewport()
}

test('Resumen: las portadas llegan por tandas, cada periodo desde el principio, y «atrás» vuelve al sitio', async ({ page }) => {
  await load(page)
  await page.getByRole('link', { name: 'Resumen' }).click()
  const covers = page.locator('.summary-covers a')
  await expect(covers).toHaveCount(60)
  const total = Number(await page.getByRole('heading', { name: /Leídos/ }).locator('xpath=..').locator('.num').last().innerText())
  expect(total).toBeGreaterThan(100)

  // Pasar por «Estadísticas» y volver no deja la lista parada en la primera tanda.
  await page.getByRole('button', { name: 'Estadísticas' }).click()
  await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Resumen' }).click()
  await scrollToEnd(page)
  await expect(covers).toHaveCount(total)

  // Otro periodo empieza en su primera tanda.
  await page.getByRole('button', { name: 'Siempre', exact: true }).click()
  await expect(covers).toHaveCount(60)
  await scrollToEnd(page)
  await expect.poll(() => covers.count()).toBeGreaterThan(total)
  await openAndReturn(page, '.summary-covers a', 250)
})

test('Biblioteca: los leídos del año llegan por tandas y «atrás» vuelve al sitio', async ({ page }) => {
  await load(page)
  await page.goto('/')
  const covers = page.locator('.library-side .cover-grid a')
  await expect(covers).toHaveCount(60)
  await scrollToEnd(page)
  await expect.poll(() => covers.count()).toBeGreaterThan(120)
  await openAndReturn(page, '.library-side .cover-grid a', 110)
})
