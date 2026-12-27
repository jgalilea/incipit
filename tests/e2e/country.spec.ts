/** Ajustes → país de las ediciones (fase 4). Con CAPTURAS=/carpeta, además se capturan las pantallas. */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.CAPTURAS

const publisher = (page: Page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const b: { publisher?: string } = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').get('p')
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return b.publisher
  })

for (const scheme of ['light', 'dark'] as const) {
  test(`el país elegido decide la edición de lo que se añade (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await mockOpenLibrary(page)
    // Una obra con edición de España y de Argentina.
    await page.route(/openlibrary\.org\/works\/OL3W\/editions\.json/, (route) =>
      route.fulfill({
        contentType: 'application/json',
        headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({
          size: 2,
          entries: [
            { key: '/books/OL31M', title: 'Pedro Páramo', publishers: ['Cátedra'], publish_date: '2015', isbn_13: ['9788437604183'], number_of_pages: 130, covers: [3001] },
            { key: '/books/OL32M', title: 'Pedro Páramo', publishers: ['Sudamericana'], publish_date: '2015', isbn_13: ['9789870000013'], number_of_pages: 140, covers: [3001] },
          ],
        }),
      }),
    )
    await page.goto('/ajustes')
    await expect(page.getByLabel('Ediciones de')).toHaveValue('ES')
    await expect(page.getByText('Se prefieren las ediciones publicadas en España.')).toBeVisible()
    await page.getByLabel('Ediciones de').selectOption('AR')
    await expect(page.getByText('Se prefieren las ediciones publicadas en Argentina.')).toBeVisible()
    await page.reload()
    await expect(page.getByLabel('Ediciones de')).toHaveValue('AR')
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).disableRules(['meta-viewport']).analyze()
    expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
    if (DIR) await page.screenshot({ path: `${DIR}/6-ajustes-pais-${scheme}.png`, fullPage: true })

    await page.goto('/buscar')
    await page.getByRole('searchbox').fill('pedro paramo')
    await page.getByRole('button', { name: /Pedro Páramo/ }).click()
    await expect(page.locator('.hit-preview')).toContainText('Sudamericana, 2015')
  })
}

test('«También los que tengo»: cambia la edición de los libros, menos lo escrito a mano; «Solo los nuevos», ninguna', async ({ page }) => {
  await mockOpenLibrary(page)
  await page.route(/openlibrary\.org\/works\/OL3W\/editions\.json/, (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        size: 2,
        entries: [
          { key: '/books/OL31M', title: 'Pedro Páramo', publishers: ['Cátedra'], isbn_13: ['9788437604183'], number_of_pages: 130, covers: [3001] },
          { key: '/books/OL32M', title: 'Pedro Páramo', publishers: ['Sudamericana'], isbn_13: ['9789870000013'], number_of_pages: 140, covers: [3001] },
        ],
      }),
    }),
  )
  const book = {
    id: 'p',
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    workId: 'OL3W',
    editionId: 'OL31M',
    title: 'Pedro Páramo',
    authors: ['Juan Rulfo'],
    publisher: 'Cátedra',
    pages: 130,
    status: 'toRead',
    rating: 0,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'search',
    enrichedAt: Date.UTC(2030, 0, 1),
  }
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, books: [book], readings: [] })),
  })
  await expect(page.getByRole('status').filter({ hasText: 'Copia importada' })).toBeVisible()

  // Editar las páginas en la ficha las marca como escritas.
  await page.goto('/libro/p')
  await page.getByRole('button', { name: 'Editar' }).click()
  await page.getByLabel('Páginas').fill('999')
  await page.getByRole('button', { name: 'Guardar' }).click()
  // Se guarda en segundo plano: recargar antes de verlo en la ficha podía perder lo escrito.
  await expect(page.locator('.book-data')).toContainText('999')

  await page.goto('/ajustes')
  const ask = page.getByRole('group', { name: '¿Cambiar también los libros que ya tienes?' })
  await page.getByLabel('Ediciones de').selectOption('MX')
  await ask.getByRole('button', { name: 'Solo los nuevos' }).click()
  await expect(ask).toHaveCount(0)
  await page.getByLabel('Ediciones de').selectOption('AR')
  await expect(ask).toBeVisible()
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).disableRules(['meta-viewport']).analyze()
  expect(r.violations.map((v) => `${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
  if (DIR) {
    await ask.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${DIR}/1-tambien-los-que-tengo-light.png` })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.screenshot({ path: `${DIR}/1-tambien-los-que-tengo-dark.png` })
    await page.emulateMedia({ colorScheme: 'light' })
  }
  await ask.getByRole('button', { name: 'También los que tengo' }).click()
  // Va en segundo plano: cuando acaba, no queda nada pendiente.
  await expect.poll(() => publisher(page), { timeout: 10_000 }).toBe('Sudamericana')
  await page.goto('/libro/p')
  await expect(page.locator('.book-data')).toContainText('Sudamericana')
  await expect(page.locator('.book-data')).toContainText('999')
})
