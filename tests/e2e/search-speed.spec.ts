/**
 * Buscar más ligero (fase 5): el primer resultado se adelanta y volver atrás no repite peticiones.
 */
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary, type CatalogLog } from './catalog'

const count = (log: CatalogLog, part: string) => log.urls.filter((u) => u.includes(part)).length
const workUrl = (id: string) => `/works/${id}.json`
const editionsUrl = (id: string) => `/works/${id}/editions.json`
/** Espera más que la pausa de 0,8 s antes de adelantar. */
const pause = (page: Page) => page.waitForTimeout(1600)

async function searchFor(page: Page, q: string) {
  await page.getByRole('searchbox').fill(q)
  await expect(page.locator('.hits .hit').first()).toBeVisible()
}

test('el primer resultado se adelanta: obra y ediciones, sin Wikidata, y abrirlo no las repite', async ({ page }) => {
  const log = await mockOpenLibrary(page)
  await page.goto('/buscar')
  await searchFor(page, 'sanderson')
  await expect.poll(() => count(log, editionsUrl('OL6W'))).toBe(1)
  await expect.poll(() => count(log, workUrl('OL6W'))).toBe(1)
  await pause(page)
  // Solo el primero; y nada de su ficha en Wikidata (eso, al abrirlo).
  expect(log.urls.filter((u) => u.includes('/works/'))).toHaveLength(2)
  expect(count(log, 'wdt:P648 "OL6W"')).toBe(0)

  await page.locator('.hits .hit').first().click()
  await expect(page.locator('.hit-preview')).toContainText('Nova')
  expect(count(log, editionsUrl('OL6W'))).toBe(1)
  expect(count(log, workUrl('OL6W'))).toBe(1)
})

test('abrir el primero mientras se está adelantando no lo pide dos veces', async ({ page }) => {
  const log = await mockOpenLibrary(page)
  let release!: () => void
  const held = new Promise<void>((r) => (release = r))
  const sent: string[] = []
  await page.route('https://openlibrary.org/works/**', async (route) => {
    sent.push(route.request().url())
    await held
    await route.fallback()
  })
  await page.goto('/buscar')
  await searchFor(page, 'sanderson')
  await expect.poll(() => sent.length).toBe(2)
  await page.locator('.hits .hit').first().click()
  await expect(page.locator('.hit-preview')).toBeVisible()
  await page.waitForTimeout(500)
  expect(sent).toHaveLength(2)
  release()
  await expect(page.locator('.hit-preview')).toContainText('Nova')
  expect(count(log, editionsUrl('OL6W'))).toBe(1)
})

test('abrir otro resultado cancela lo que se estaba adelantando, y no espera por ello', async ({ page }) => {
  await mockOpenLibrary(page)
  const cancelled: string[] = []
  page.on('requestfailed', (r) => cancelled.push(r.url()))
  // Lo del primero no contesta nunca.
  await page.route(/openlibrary\.org\/works\/OL6W/, () => undefined)
  await page.goto('/buscar')
  const preloading = page.waitForRequest((r) => r.url().includes(editionsUrl('OL6W')))
  await searchFor(page, 'sanderson')
  await preloading
  await page.locator('.hits .hit').nth(1).click()
  await expect.poll(() => cancelled.filter((u) => u.includes('/works/OL6W')).length).toBe(2)
  await expect(page.locator('.hit-preview')).toContainText('Nova')
})

test('antes de la pausa, otra búsqueda deja sin adelantar la primera', async ({ page }) => {
  const log = await mockOpenLibrary(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox').fill('sanderson')
  // `waitFor` avisa al momento (`expect` puede tardar medio segundo en mirar otra vez); Intro busca sin esperar.
  await page.locator('.hits .hit').first().waitFor()
  await page.getByRole('searchbox').fill('dune')
  await page.getByRole('searchbox').press('Enter')
  await expect.poll(() => count(log, editionsUrl('OL2W'))).toBe(1)
  expect(count(log, editionsUrl('OL6W'))).toBe(0)
})

test('lo que ya está en la biblioteca no se adelanta, y volver atrás no repite la búsqueda', async ({ page }) => {
  const log = await mockOpenLibrary(page)
  await page.goto('/buscar')
  await searchFor(page, 'dune')
  // Que lleguen las sagas y el adelanto.
  await expect.poll(() => count(log, 'VALUES ?olid')).toBe(1)
  await page.locator('.hits .hit').first().click()
  const preview = page.locator('.hit-preview')
  await expect(preview).toContainText('Debolsillo')
  await preview.getByRole('button', { name: 'Leído', exact: true }).click()
  await preview.getByRole('button', { name: 'Abrir ficha' }).click()
  await expect(page.locator('.book-data')).toBeVisible()
  await pause(page)

  const before = { search: count(log, '/search.json'), series: count(log, 'VALUES ?olid'), works: count(log, '/works/OL2W') }
  await page.goBack()
  await expect(page.locator('.hits .hit').first()).toContainText('En tu biblioteca')
  await pause(page)
  expect({ search: count(log, '/search.json'), series: count(log, 'VALUES ?olid'), works: count(log, '/works/OL2W') }).toEqual(before)
})
