/** Alta a mano y «Editar» (revisión independiente, 25-12-2026). */
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

/** «Pedro Páramo» con dos ediciones: la de España y otra para elegir. */
async function twoEditions(page: Page) {
  await mockOpenLibrary(page)
  await page.route('https://openlibrary.org/works/OL3W/editions.json**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({
        size: 2,
        entries: [
          { key: '/books/OL31M', title: 'Pedro Páramo', publishers: ['Cátedra'], languages: [{ key: '/languages/spa' }], isbn_13: ['9788437604183'], number_of_pages: 130, covers: [3001] },
          { key: '/books/OL32M', title: 'Pedro Páramo', publishers: ['Sudamericana'], languages: [{ key: '/languages/spa' }], isbn_13: ['9789870000013'], number_of_pages: 140, covers: [3001] },
        ],
      }),
    }),
  )
}

const book = (page: Page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: Record<string, unknown>[] = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').getAll()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return all[0]
  })

async function add(page: Page, isbn: string) {
  await page.goto(`/nuevo?isbn=${isbn}`)
  await page.getByLabel('Título').fill('Nada')
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Nada' })).toBeVisible()
}

test('al añadir a mano con ISBN, los géneros llegan sin volver a abrir la app', async ({ page }) => {
  await mockOpenLibrary(page)
  await add(page, '9788423357000')
  await expect(page.locator('.book-genres')).not.toContainText('Sin género')
  await expect.poll(async () => (await book(page))?.genres).toMatchObject({ source: 'auto', ids: [expect.any(String)] })
})

test('«Editar» solo guarda lo que se ha cambiado: lo que cambió entretanto se queda y no cuenta como escrito', async ({ page, context }) => {
  await twoEditions(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox').fill('pedro paramo')
  await page.getByRole('button', { name: /Pedro Páramo/ }).click()
  await page.getByRole('button', { name: 'Pendiente', exact: true }).click()
  await page.getByRole('button', { name: 'Abrir ficha' }).click()
  await expect.poll(async () => (await book(page))?.enrichedAt).toBeTruthy()
  const before = (await book(page))!
  await page.getByRole('button', { name: 'Editar' }).click()
  await expect(page.getByLabel('Editorial')).toHaveValue(String(before.publisher))

  // La edición cambia mientras el formulario está abierto (aquí, desde otra pestaña).
  const other = await context.newPage()
  await twoEditions(other)
  await other.goto(page.url())
  await other.getByRole('button', { name: 'Cambiar edición' }).click()
  await other.locator('.edition-picker').getByRole('button', { name: /Sudamericana/ }).click()
  await expect(other.locator('.book-data')).toContainText('Sudamericana')

  await page.getByLabel('Saga').fill('Mi saga')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.locator('.book-data')).toContainText('Mi saga')
  await expect(page.locator('.book-data')).toContainText('Sudamericana')
  const after = (await book(page))!
  expect(after).toMatchObject({ series: 'Mi saga', seriesSource: 'manual', publisher: 'Sudamericana' })
  expect(after.editionId).not.toBe(before.editionId)
  expect(Object.entries(after).filter(([k, v]) => k.startsWith('manual') && v !== undefined)).toEqual([])
})
