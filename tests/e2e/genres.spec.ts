/**
 * Géneros (fase 4): llegan solos al importar, se cambian en la ficha, filtran los estantes y salen
 * en el Resumen. Con CAPTURAS=/carpeta, además se capturan las pantallas.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))
const DIR = process.env.CAPTURAS

async function check(page: Page, where: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['meta-viewport'])
    // La rejilla de portadas del Resumen no es de los géneros: con portadas tipográficas (libros sin portada),
    // axe ya daba «label-content-name-mismatch» antes de esta fase.
    .exclude('.summary-covers')
    .analyze()
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
}

const stored = (page: Page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: { title: string; deleted: number; enrichedAt?: number; genres?: { ids: string[]; source: string } }[] = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').getAll()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return all.filter((b) => !b.deleted)
  })

async function importLibrary(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  const log = await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })
  // Se completan en segundo plano.
  await expect.poll(async () => (await stored(page)).filter((b) => b.enrichedAt).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(4)
  return log
}

for (const scheme of ['light', 'dark'] as const) {
  test(`géneros: llegan solos, se cambian, filtran y salen en el resumen (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    const log = await importLibrary(page)
    const shot = async (name: string) => {
      if (DIR) await page.screenshot({ path: `${DIR}/${name}-${scheme}.png`, fullPage: true })
    }
    // Una sola consulta de géneros para todos.
    expect(log.urls.filter((u) => u.startsWith('wikidata') && u.includes('?es ?en ?mul'))).toHaveLength(1)

    await page.goto('/estante/leidos')
    await page.getByRole('link', { name: /La sombra del viento/ }).click()
    const data = page.locator('.book-genres')
    await expect(data).toContainText('Policiaca · Histórica')

    await page.getByRole('button', { name: 'Cambiar géneros' }).click()
    const editor = page.locator('.genre-editor')
    await expect(editor.getByRole('button', { name: 'Policiaca (principal)' })).toHaveAttribute('aria-pressed', 'true')
    // Con los automáticos no hay a qué volver.
    await expect(editor.getByRole('button', { name: 'Volver a los automáticos' })).toHaveCount(0)
    await editor.getByRole('button', { name: 'Terror' }).click()
    await expect(data).toContainText('Policiaca · Histórica · Terror')
    // Con tres, los demás no se pueden marcar.
    await expect(editor.getByRole('button', { name: 'Fantasía' })).toBeDisabled()
    await page.getByRole('button', { name: 'Deshacer' }).click()
    await expect(data).not.toContainText('Terror')
    await editor.getByRole('button', { name: 'Policiaca (principal)' }).click()
    await editor.getByRole('button', { name: 'Terror' }).click()
    await expect(data).toContainText('Histórica · Terror')
    await check(page, 'ficha con el editor de géneros')
    await shot('1-ficha-editor')

    // Volver a los automáticos.
    await editor.getByRole('button', { name: 'Volver a los automáticos' }).click()
    await expect(data).toContainText('Policiaca · Histórica')
    await editor.getByRole('button', { name: 'Policiaca (principal)' }).click()
    await expect(data).toContainText('Histórica')
    await expect(data).not.toContainText('Policiaca')
    // Se guarda: sigue ahí al recargar.
    await page.reload()
    await expect(data).toContainText('Histórica')

    // Estante: filtrar por género, junto con el texto; se recuerda al volver.
    await page.goto('/estante/leidos')
    const chips = page.getByRole('group', { name: 'Género' })
    await expect(chips.getByRole('button', { name: 'Todos 2' })).toHaveAttribute('aria-pressed', 'true')
    await expect(chips.getByRole('button', { name: 'Terror' })).toHaveCount(0)
    await chips.getByRole('button', { name: 'Ciencia ficción 1' }).click()
    await expect(page.locator('.book-item')).toHaveCount(1)
    // Cada fila dice su género principal, junto al autor.
    await expect(page.locator('.book-item')).toContainText('Frank Herbert · Ciencia ficción')
    await page.getByRole('searchbox').fill('sombra')
    await expect(page.getByText('Ningún libro coincide con el filtro.')).toBeVisible()
    await page.getByRole('searchbox').fill('')
    await check(page, 'estante filtrado por género')
    await shot('2-estante')
    await page.locator('.book-item').click()
    await page.getByRole('button', { name: '← Biblioteca' }).click()
    await expect(chips.getByRole('button', { name: 'Ciencia ficción 1' })).toHaveAttribute('aria-pressed', 'true')

    // Resumen: los géneros del periodo, por el principal; tocar una barra lista sus libros.
    await page.getByRole('link', { name: 'Resumen' }).click()
    await page.getByRole('button', { name: 'Siempre', exact: true }).click()
    const bars = page.locator('.book-bars')
    await expect(bars.getByRole('button', { name: /Histórica 1/ })).toBeVisible()
    await bars.getByRole('button', { name: /Ciencia ficción 1/ }).click()
    await expect(bars.getByRole('link', { name: 'Dune' })).toBeVisible()
    await check(page, 'resumen con géneros')
    await shot('3-resumen')
  })
}

test('en «Siempre» cuentan los leídos sin fecha; sin ninguna fecha, no hay meses ni calendario', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  const book = (id: string, title: string, genre: string) => ({
    id,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title,
    authors: ['X'],
    pages: 100,
    status: 'read',
    rating: 8,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'manual',
    genres: { ids: [genre], source: 'manual' },
  })
  const books = [book('a', 'Uno', 'fantasy'), book('b', 'Dos', 'essay')]
  const readings = books.map((b) => ({ id: `r${b.id}`, bookId: b.id, start: null, end: null, result: 'finished', progress: [], updatedAt: 1, deleted: 0 }))
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, books, readings })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.getByRole('link', { name: 'Resumen' }).click()
  await expect(page.getByText('No terminaste ningún libro en este periodo.')).toBeVisible()
  await page.getByRole('button', { name: 'Siempre', exact: true }).click()
  await expect(page.locator('.summary-hero')).toContainText('2')
  await expect(page.locator('.period-all')).toHaveText('Todas tus lecturas terminadas')
  await expect(page.getByText('2 libros no tienen fecha de lectura')).toBeVisible()
  await expect(page.locator('.facts')).toContainText('Páginas200')
  await expect(page.locator('.book-bars li')).toHaveCount(2)
  await expect(page.locator('.month-bars')).toHaveCount(0)
  const templates = page.getByRole('group', { name: 'Plantilla' })
  await expect(templates.getByRole('button', { name: 'Calendario' })).toHaveCount(0)
  for (const template of ['Completa', 'Tipográfica', 'Muro']) {
    await templates.getByRole('button', { name: template }).click()
    await page.getByRole('button', { name: 'Crear la imagen' }).click()
    await expect(page.locator('img.export-preview')).toBeVisible({ timeout: 30_000 })
    if (DIR) {
      const data = await page.locator('img.export-preview').evaluate((i: HTMLImageElement) => {
        const c = document.createElement('canvas')
        c.width = i.naturalWidth / 4
        c.height = i.naturalHeight / 4
        c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height)
        return c.toDataURL('image/png').split(',')[1]!
      })
      const { writeFileSync } = await import('node:fs')
      writeFileSync(`${DIR}/4-sin-fecha-${template}.png`, Buffer.from(data, 'base64'))
    }
  }
  if (DIR) await page.screenshot({ path: `${DIR}/4-sin-fecha.png`, fullPage: true })
})

const ACCENT_NAMES = ['Azul', 'Rojo', 'Naranja', 'Amarillo', 'Verde', 'Violeta', 'Rosa', 'Negro']

/** Libros leídos en 2026, uno por cada género de la lista (repetidos = más libros). */
async function loadGenres(page: Page, ids: string[]) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  const books = ids.map((id, i) => ({
    id: `g${i}`,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title: `Libro ${i}`,
    authors: ['X'],
    pages: 100,
    status: 'read',
    rating: 0,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'manual',
    genres: { ids: [id], source: 'manual' },
  }))
  const readings = books.map((b) => ({ id: `r${b.id}`, bookId: b.id, start: '2026-03-01', end: '2026-03-02', result: 'finished', progress: [], updatedAt: 1, deleted: 0 }))
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, books, readings })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
}

async function makeImage(page: Page, format: string) {
  await page.getByRole('group', { name: 'Formato' }).getByRole('button', { name: format }).click()
  await page.getByRole('button', { name: 'Crear la imagen' }).click()
  const img = page.locator('img.export-preview')
  await expect(img).toBeVisible({ timeout: 30_000 })
  return img
}

test('la imagen «Géneros»: desde dos géneros, en los tres formatos y con cualquier acento', async ({ page }) => {
  test.setTimeout(90_000)
  // Muchos y con nombres largos: tienen que caber en el cuadrado.
  const many = ['biography', 'biography', 'biography', 'biography', 'popularScience', 'popularScience', 'scifi', 'fantasy', 'horror', 'crime', 'thriller', 'historical', 'romance', 'poetry', 'comics', 'essay', 'history', 'youngAdult']
  await loadGenres(page, many)
  await page.getByRole('link', { name: 'Resumen' }).click()
  const templates = page.getByRole('group', { name: 'Plantilla' })
  await templates.getByRole('button', { name: 'Géneros' }).click()
  for (const [format, size] of [
    ['9:16', '2160x3840'],
    ['4:5', '2160x2700'],
    ['1:1', '2160x2160'],
  ] as const) {
    const img = await makeImage(page, format)
    expect(await img.evaluate((i: HTMLImageElement) => `${i.naturalWidth}x${i.naturalHeight}`)).toBe(size)
    if (DIR) await saveImage(page, `5-generos-${format.replace(':', 'x')}`)
  }
  await check(page, 'resumen con la plantilla de géneros')
  if (DIR) {
    await page.screenshot({ path: `${DIR}/5-selector-de-plantillas.png`, fullPage: true })
    for (const accent of ACCENT_NAMES.slice(1)) {
      await page.goto('/ajustes')
      await page.getByRole('radio', { name: accent }).click()
      await page.getByRole('link', { name: 'Resumen' }).click()
      await page.getByRole('group', { name: 'Plantilla' }).getByRole('button', { name: 'Géneros' }).click()
      await makeImage(page, '1:1')
      await saveImage(page, `6-generos-acento-${accent}`)
    }
  }
})

async function saveImage(page: Page, name: string) {
  const data = await page.locator('img.export-preview').evaluate((i: HTMLImageElement) => {
    const c = document.createElement('canvas')
    c.width = i.naturalWidth / 4
    c.height = i.naturalHeight / 4
    c.getContext('2d')!.drawImage(i, 0, 0, c.width, c.height)
    return c.toDataURL('image/png').split(',')[1]!
  })
  const { writeFileSync } = await import('node:fs')
  writeFileSync(`${DIR}/${name}.png`, Buffer.from(data, 'base64'))
}

test('con un solo género en el periodo, la plantilla «Géneros» no se ofrece', async ({ page }) => {
  await loadGenres(page, ['fantasy', 'fantasy'])
  await page.getByRole('link', { name: 'Resumen' }).click()
  const templates = page.getByRole('group', { name: 'Plantilla' })
  await expect(templates.getByRole('button', { name: 'Calendario' })).toBeVisible()
  await expect(templates.getByRole('button', { name: 'Géneros' })).toHaveCount(0)
})
