/**
 * La saga de Open Library, de respaldo de Wikidata (decidido con el usuario el
 * 24-12-2026): un libro que Wikidata no tiene recibe la saga que repiten dos de
 * sus ediciones, sin consultas nuevas (las ediciones ya se pidieron al emparejar
 * o se piden una vez), y la colección de la editorial no cuela.
 */
import { expect, test } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

test('un libro que Wikidata no tiene recibe la saga de sus ediciones de Open Library', async ({ page }) => {
  await mockOpenLibrary(page)
  let editionRequests = 0
  page.on('request', (r) => r.url().includes('/works/OL13W/editions.json') && editionRequests++)
  await page.goto('/ajustes')
  const book = {
    id: 't1',
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title: 'Un mago de Terramar',
    authors: ['Ursula K. Le Guin'],
    workId: 'OL13W',
    status: 'toRead',
    rating: 0,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'manual',
    match: { state: 'matched', confidence: 'high' },
  }
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-24T10:00:00Z', books: [book], readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.goto('/estante/pendientes')
  const item = page.locator('.book-item').filter({ hasText: 'Un mago de Terramar' })
  // «The Earthsea Cycle, #1» y «Earthsea Cycle #1» son la misma; «Minotauro ; 12», una colección.
  await expect(item).toContainText('Earthsea Cycle · 1', { timeout: 20_000 })
  await expect(item).not.toContainText('Minotauro')
  // Las ediciones se piden una sola vez (la primera página).
  expect(editionRequests).toBe(1)
})
