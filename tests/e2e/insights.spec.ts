/**
 * Estadísticas (fase 4): pestaña del Resumen con el mismo periodo. Con CAPTURAS=/carpeta, además se
 * capturan las pantallas.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.CAPTURAS

async function check(page: Page, where: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['meta-viewport'])
    .analyze()
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
}

interface B {
  title: string
  author: string
  genre?: string
  pages?: number
  rating?: number
  year?: number
  status?: string
  added?: string
  readings?: [string | null, string | null, string?, number?][]
}

const LIBRARY: B[] = [
  { title: 'El faro de sal', author: 'Inés Vidal', genre: 'fantasy', pages: 320, rating: 9, year: 2019, readings: [['2026-02-01', '2026-02-09']] },
  { title: 'Órbita baja', author: 'Teo Marín', genre: 'scifi', pages: 210, rating: 8, year: 1968, readings: [['2026-03-01', '2026-03-02']] },
  { title: 'Las hijas del norte', author: 'Inés Vidal', genre: 'fantasy', pages: 640, rating: 8, year: 2021, readings: [['2026-04-01', '2026-05-11']] },
  { title: 'Pan y ceniza', author: 'Marta Gil', genre: 'youngAdult', rating: 6, year: 1932, readings: [[null, '2026-06-01']] },
  { title: 'Una vida', author: 'Clara Soto', genre: 'biography', pages: 400, rating: 7, readings: [['2025-01-01', '2025-01-20']] },
  { title: 'La sala azul', author: 'Clara Soto', genre: 'crime', pages: 280, rating: 7, year: 2005, readings: [['2025-07-01', '2025-07-05']] },
  { title: 'Sin fecha', author: 'Bruno Lara', genre: 'essay', pages: 150, rating: 5, year: 1990, readings: [[null, null]] },
  { title: 'Ceniza roja', author: 'Bruno Lara', genre: 'scifi', status: 'abandoned', readings: [['2026-01-01', '2026-01-15', 'abandoned', 0.31]] },
  { title: 'La casa vacía', author: 'Bruno Lara', status: 'toRead', added: '2022-03-01' },
  { title: 'Otro pendiente', author: 'Teo Marín', status: 'toRead', added: '2026-11-01' },
]

async function load(page: Page, library: B[] = LIBRARY) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  const books = library.map((b, i) => ({
    id: `b${i}`,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    title: b.title,
    authors: [b.author],
    pages: b.pages,
    originalYear: b.year,
    status: b.status ?? 'read',
    rating: b.rating ?? 0,
    notes: '',
    progressUnit: null,
    addedAt: b.added ?? '2024-01-01',
    source: 'manual',
    genres: b.genre ? { ids: [b.genre], source: 'manual' } : undefined,
  }))
  const readings = library.flatMap((b, i) =>
    (b.readings ?? []).map(([start, end, result, fraction], j) => ({
      id: `r${i}-${j}`,
      bookId: `b${i}`,
      start,
      end,
      result: result ?? 'finished',
      progress: fraction ? [{ date: start, fraction }] : [],
      updatedAt: 1,
      deleted: 0,
    })),
  )
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, books, readings })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.getByRole('link', { name: 'Resumen' }).click()
  await page.getByRole('group', { name: 'Vista' }).getByRole('button', { name: 'Estadísticas' }).click()
}

for (const scheme of ['light', 'dark'] as const) {
  test(`estadísticas del año, comparar, listar libros y volver (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await load(page)
    const view = page.locator('.insights')
    const bar = (name: RegExp) => view.getByRole('button', { name })
    await expect(page.getByRole('heading', { name: /2026/ })).toContainText('4 libros')
    await expect(bar(/^Fantasía 2$/)).toBeVisible()
    await expect(bar(/^Ficción 3$/)).toBeVisible()
    await expect(bar(/^Juvenil o infantil 1$/)).toBeVisible()
    await expect(bar(/^Menos de 300 1$/)).toBeVisible()
    await expect(view).toContainText('Un libro no tiene número de páginas')
    // Ritmo: 9, 2 y 41 días; 1.170 páginas en 52.
    await expect(view.locator('.pace-grid')).toContainText('Días por libro17,3')
    await expect(view.locator('.pace-grid')).toContainText('Páginas al día23')
    await expect(view.locator('.pace-grid')).toContainText('2 dÓrbita baja')
    await expect(view.locator('.pace-grid')).toContainText('41 dLas hijas del norte')
    await expect(view).toContainText('media 7,8')
    await expect(bar(/^Inés Vidal 2$/)).toBeVisible()
    await expect(bar(/^Antes de 1950 1$/)).toBeVisible()
    await expect(view).toContainText('1 libro, dejado al 31 %.')
    await expect(view).toContainText('2 libros esperan. El que más: La casa vacía, desde hace 4 años.')

    // Comparar: lo que solo había en 2025 también sale.
    await view.getByRole('checkbox', { name: 'Comparar con 2025' }).check()
    await expect(bar(/^Fantasía 2 en 2026, 2025: 0$/)).toBeVisible()
    const only = bar(/^Biografía y memorias 0 en 2026, 2025: 1$/)
    await expect(only).toContainText('2025: 1')
    await expect(bar(/^Clara Soto 0 en 2026, 2025: 2$/)).toBeVisible()
    await only.click()
    await expect(view.getByRole('link', { name: 'Una vida' })).toBeVisible()
    await expect(view).toContainText('Ninguno.')
    await check(page, 'estadísticas comparando')
    if (DIR) await page.screenshot({ path: `${DIR}/1-estadisticas-comparando-${scheme}.png`, fullPage: true })
    await view.getByRole('checkbox').uncheck()

    // Tocar una barra lista sus libros; al volver de la ficha siguen la pestaña y el periodo.
    await bar(/^Fantasía 2$/).click()
    await view.getByRole('button', { name: 'Ver los libros' }).first().click()
    await expect(view.getByRole('link', { name: 'Ceniza roja' })).toBeVisible()
    await check(page, 'estadísticas')
    if (DIR) await page.screenshot({ path: `${DIR}/2-estadisticas-${scheme}.png`, fullPage: true })
    await page.getByRole('button', { name: 'Periodo anterior' }).click()
    await expect(page.locator('.period-step b')).toHaveText('2025')
    await bar(/^Histórica|^Policiaca 1$/).first().click()
    await view.getByRole('link', { name: 'La sala azul' }).first().click()
    await expect(page.getByRole('heading', { level: 1, name: 'La sala azul' })).toBeVisible()
    await page.goBack()
    await expect(page.locator('.period-step b')).toHaveText('2025')
    await expect(view).toBeVisible()

    // Con «Fechas» y «Siempre» no se compara; «Siempre» dice cuántos no tienen fecha.
    await page.getByRole('button', { name: 'Siempre', exact: true }).click()
    await expect(view.getByRole('checkbox')).toHaveCount(0)
    await expect(view).toContainText('Un libro no tiene fecha de lectura: cuenta en todo menos en el ritmo.')
    await expect(bar(/^Ensayo 1$/)).toBeVisible()
    await page.getByRole('button', { name: 'Fechas', exact: true }).click()
    await expect(view.getByRole('checkbox')).toHaveCount(0)
  })
}

test('un periodo sin libros terminados enseña abandonados y pendientes', async ({ page }) => {
  await load(page)
  const view = page.locator('.insights')
  await page.getByRole('button', { name: 'Mes', exact: true }).click()
  await expect(view).toContainText('No terminaste ningún libro en este periodo.')
  await expect(view).toContainText('Ninguno en este periodo.')
  await expect(view).toContainText('2 libros esperan.')
  await expect(view.locator('.book-bars')).toHaveCount(0)
  // Enero: nada terminado, pero sí uno abandonado.
  for (let i = 0; i < 11; i++) await page.getByRole('button', { name: 'Periodo anterior' }).click()
  await expect(page.locator('.period-step b')).toHaveText('enero 2026')
  await expect(view).toContainText('1 libro, dejado al 31 %.')
  // Febrero comparado con enero; marzo con febrero, y las categorías de febrero siguen a la vista.
  await page.getByRole('button', { name: 'Periodo siguiente' }).click()
  await view.getByRole('checkbox').check()
  await expect(view).toContainText('En Enero 2026 no terminaste ningún libro.')
  await check(page, 'estadísticas sin periodo anterior')
})
