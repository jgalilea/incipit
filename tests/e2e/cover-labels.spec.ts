/**
 * El nombre de los enlaces que son solo una portada contiene lo que se lee en ella (WCAG 2.5.3): sin
 * imagen o mientras carga se ve la portada tipográfica, con título y autor (fase 5).
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

// Sin service worker, la imagen que no llega se puede simular.
test.use({ serviceWorkers: 'block' })

async function mismatches(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const r = await new AxeBuilder({ page }).withRules(['label-content-name-mismatch']).analyze()
  return r.violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))
}

test('Biblioteca, Resumen y cuadrícula del estante: el nombre incluye lo que se ve', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  // Las imágenes de las portadas no llegan nunca: la del libro que la tiene se queda «cargando».
  await page.route('**/covers.openlibrary.org/**', () => undefined)
  const book = (id: string, title: string, author: string, coverId?: number) => ({
    id,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title,
    authors: [author],
    coverId,
    status: 'read',
    rating: 8,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'manual',
  })
  const books = [book('a', 'Nada', 'Carmen Laforet'), book('b', 'Dune', 'Frank Herbert', 12345)]
  const readings = books.map((b) => ({ id: `r${b.id}`, bookId: b.id, start: '2026-01-01', end: '2026-02-01', result: 'finished', progress: [], updatedAt: 1, deleted: 0 }))
  await page.goto('/ajustes')
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, books, readings })) })
  await expect(page.getByRole('status')).toContainText('Copia importada')

  const names = async (selector: string) => {
    const links = page.locator(selector)
    await expect(links).toHaveCount(2)
    await expect(links.locator('.cover-empty')).toHaveCount(2)
    return (await links.evaluateAll((as) => as.map((a) => a.getAttribute('aria-label')))).sort()
  }

  await page.getByRole('link', { name: 'Biblioteca' }).click()
  expect(await names('.library-side .cover-grid a')).toEqual(['Dune, Frank Herbert', 'Nada, Carmen Laforet'])
  expect(await mismatches(page)).toEqual([])

  await page.getByRole('link', { name: 'Resumen' }).click()
  expect(await names('.summary-covers a')).toEqual(['Dune, Frank Herbert', 'Nada, Carmen Laforet'])
  expect(await mismatches(page)).toEqual([])

  await page.goto('/estante/leidos')
  await page.getByRole('button', { name: /cuadrícula/i }).click()
  expect(await names('.shelf-grid a')).toEqual(['Dune, Frank Herbert, 8 de 10, Muy bueno', 'Nada, Carmen Laforet, 8 de 10, Muy bueno'])
  expect(await mismatches(page)).toEqual([])
})
