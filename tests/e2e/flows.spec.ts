import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

/** Fecha fija: 21 de diciembre de 2026, por la mañana en Madrid. */
async function setup(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  const log = await mockOpenLibrary(page)
  return log
}

async function addFromSearch(page: Page, query: string, title: string, status: string) {
  await page.getByRole('link', { name: 'Buscar' }).click()
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill(query)
  await page.getByRole('button', { name: new RegExp(title) }).click()
  await page.getByRole('button', { name: status, exact: true }).click()
  await expect(page.locator('.hit-added')).toContainText(`Añadido a ${status}`)
}

test('buscar, añadir, anotar el progreso y terminar un libro', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Incipit' })).toBeVisible()
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()

  await addFromSearch(page, 'sombra viento', 'La sombra del viento', 'Leyendo')
  await page.getByRole('link', { name: 'Biblioteca' }).click()

  // La edición principal es la española de Planeta: ni la catalana (Columna) ni la de CreateSpace.
  // Las páginas, de la BNE (569), que corrige las de Open Library (576).
  const row = page.locator('.now-row').filter({ hasText: 'La sombra del viento' })
  await expect(row).toBeVisible()
  await expect(row.getByText('Desde 21.12')).toBeVisible()
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const req = indexedDB.open('incipit')
        const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
        const books: { title: string; publisher?: string; pages?: number }[] = await new Promise((r) => {
          const q = db.transaction('books').objectStore('books').getAll()
          q.onsuccess = () => r(q.result)
        })
        db.close()
        return books.map((b) => `${b.title}|${b.publisher}|${b.pages}`)
      }),
    )
    .toEqual(['La sombra del viento|Planeta|569'])

  // Progreso sin abrir el libro: «+», luego +5 %, luego escribir 62.
  await row.getByRole('button', { name: 'Anotar por dónde vas' }).click()
  await row.getByRole('button', { name: /avanzar/ }).click()
  await expect(row.getByRole('slider', { name: 'Por dónde vas' })).toHaveAttribute('aria-valuetext', '5 %, página 28 de 569')
  await row.getByRole('spinbutton', { name: 'Porcentaje' }).fill('62')
  await expect(row.getByRole('slider', { name: 'Por dónde vas' })).toHaveAttribute('aria-valuenow', '62')
  // Con el teclado, de punto en punto.
  await row.getByRole('slider', { name: 'Por dónde vas' }).press('ArrowRight')
  await expect(row.getByRole('slider', { name: 'Por dónde vas' })).toHaveAttribute('aria-valuenow', '63')
  // En páginas, ±10.
  await row.getByRole('button', { name: 'Pág.' }).click()
  await expect(row.getByRole('spinbutton', { name: 'Página' })).toHaveValue('358')
  await row.getByRole('button', { name: /avanzar/ }).click()
  await expect(row.getByRole('spinbutton', { name: 'Página' })).toHaveValue('368')
  await row.getByRole('button', { name: 'Listo' }).click()
  await expect(row.getByRole('button', { name: /Actualizar por dónde vas \(65 %\)/ })).toBeVisible()
  await expect(row.getByText('Pág. 368 de 569')).toBeVisible()

  // Se guarda: sobrevive a recargar.
  await page.waitForTimeout(700)
  await page.reload()
  await expect(page.locator('.now-row').getByText('Pág. 368 de 569')).toBeVisible()

  // «Lo terminé» pide la puntuación en la misma fila.
  await page.getByRole('button', { name: /Actualizar por dónde vas/ }).click()
  await page.getByRole('button', { name: 'Lo terminé' }).click()
  await expect(page.getByRole('status')).toContainText('Terminado hoy, en 1 día')
  const rating = page.getByRole('slider', { name: 'Puntuación de La sombra del viento' })
  await rating.focus()
  await rating.press('End')
  await rating.press('ArrowLeft')
  await expect(rating).toHaveAttribute('aria-valuetext', '9 de 10, Excelente')
  await page.getByRole('button', { name: 'Hecho' }).click()
  await expect(page.getByText('No estás leyendo nada ahora mismo.')).toBeVisible()
  await expect(page.getByRole('heading', { name: /Leídos en 2026/ })).toContainText('1')
  await expect(page.getByRole('link', { name: 'La sombra del viento' })).toBeVisible()
})

test('ficha: estados, lecturas, deshacer y puntuación', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await addFromSearch(page, 'dune herbert', 'Dune', 'Leído')
  await page.getByRole('link', { name: 'Biblioteca' }).click()
  await page
    .getByRole('link', { name: /Leídos/ })
    .first()
    .click()
  await page.getByRole('link', { name: /Dune/ }).click()

  await expect(page.getByRole('heading', { level: 1, name: 'Dune' })).toBeVisible()
  // Debolsillo y no la ilustrada de Nova ni la de Ace en inglés.
  await expect(page.getByText('Debolsillo, 2019')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Estado' }).getByRole('button', { name: 'Leído' })).toHaveAttribute('aria-pressed', 'true')

  // Releer: nueva lectura en curso; deshacer la quita.
  await page.getByRole('button', { name: 'Leyendo' }).click()
  await expect(page.getByRole('status')).toContainText('Relectura empezada hoy')
  await expect(page.locator('.reading')).toHaveCount(2)
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.locator('.reading')).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Leído' })).toHaveAttribute('aria-pressed', 'true')

  // Corregir la fecha de inicio de la lectura.
  await page.locator('.reading-row').first().click()
  await page.getByLabel('Inicio').fill('2026-12-01')
  await expect(page.getByRole('status')).toContainText('Fechas actualizadas')
  await expect(page.locator('.reading-row').first()).toContainText('1 dic 2026 → 21 dic 2026')
  await expect(page.locator('.reading-row').first()).toContainText('21 d')

  // Puntuación con el teclado y botón «Quitar» fuera del control.
  const rating = page.getByRole('slider', { name: 'Tu puntuación' })
  await rating.focus()
  await rating.press('ArrowRight')
  await rating.press('ArrowRight')
  await expect(rating).toHaveAttribute('aria-valuenow', '2')
  await page.getByRole('button', { name: 'Quitar la puntuación' }).click()
  await expect(rating).toHaveAttribute('aria-valuetext', 'Sin puntuar')

  // Eliminar la lectura deja el libro en Pendiente; deshacer lo devuelve.
  // (El editor de la lectura sigue abierto tras corregir la fecha.)
  await page.getByRole('button', { name: 'Eliminar lectura' }).click()
  await expect(page.getByRole('button', { name: 'Pendiente' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.getByRole('button', { name: 'Leído' })).toHaveAttribute('aria-pressed', 'true')

  // Sinopsis del catálogo.
  await expect(page.getByText('Dune es una novela de ciencia ficción de Frank Herbert')).toBeVisible()
})

test('ajustes: acento y tema sin parpadeo al recargar', async ({ page }) => {
  await setup(page)
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/ajustes')
  await page.getByRole('radio', { name: 'Verde' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'green')
  await page.getByRole('button', { name: 'Oscuro' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  // Al recargar, el tema y el acento están puestos antes de que arranque React.
  await page.route('**/assets/index-*.js', async (route) => {
    await new Promise((r) => setTimeout(r, 400))
    await route.continue()
  })
  await page.reload({ waitUntil: 'commit' })
  await page.waitForSelector('body')
  const early = await page.evaluate(() => ({
    theme: document.documentElement.dataset.theme,
    accent: document.documentElement.dataset.accent,
    bg: getComputedStyle(document.body).backgroundColor,
  }))
  expect(early).toEqual({ theme: 'dark', accent: 'green', bg: 'rgb(14, 14, 14)' })

  // Auto sigue al sistema.
  await page.getByRole('button', { name: 'Auto' }).click()
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/)
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(255, 255, 255)')
  await page.emulateMedia({ colorScheme: 'dark' })
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(14, 14, 14)')
  await expect(page.getByText('Sigue al sistema (ahora: oscuro).')).toBeVisible()
})

test('alta manual con portada tipográfica', async ({ page }) => {
  await setup(page)
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill('Los asquerosos')
  await page.getByLabel(/^Autor/).fill('Santiago Lorenzo')
  await page.getByLabel('Páginas').fill('176')
  await page.getByRole('button', { name: 'Pendiente' }).click()
  await page.getByRole('button', { name: 'Añadir' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Los asquerosos' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'Los asquerosos (sin portada)' })).toBeVisible()
})

test('buscar: ficha previa con sinopsis y páginas antes de añadir', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('nada laforet')
  // La lista muestra la edición que devuelve el buscador…
  const hit = page.getByRole('button', { name: /^Nada/ })
  await expect(hit).toContainText('Nada. Edición escolar')
  await hit.click()
  const preview = page.locator('.hit-preview')
  // …y al abrirla, la cabecera pasa a ser la de la edición que se guardará.
  await expect(hit.locator('b')).toHaveText('Nada')
  // Sinopsis en español de la Wikipedia, por delante de la de Open Library.
  await expect(preview).toContainText('ganadora del primer premio Nadal')
  await expect(preview).toContainText('Fuente: Wikipedia')
  await expect(preview).toContainText('Destino, 2020')
  await expect(preview).toContainText('312')
  await expect(preview).toContainText('1945')
  // Una línea explica que es la edición en español que se guardará.
  await expect(preview).toContainText('Es la edición en español que se guardará')
  // Al añadir, el detalle sigue abierto con la confirmación; «Deshacer» lo quita de la biblioteca.
  // …sin cambiar de altura (en el móvil movía todo).
  const height = () => page.locator('.hits li.open').evaluate((li) => li.getBoundingClientRect().height)
  const before = await height()
  await preview.getByRole('button', { name: 'Pendiente', exact: true }).click()
  await expect(preview.getByRole('status')).toContainText('Añadido a Pendiente')
  expect(Math.abs((await height()) - before)).toBeLessThan(1)
  await preview.getByRole('button', { name: 'Deshacer' }).click()
  await expect(preview.getByRole('button', { name: 'Leído', exact: true })).toBeVisible()
  expect(Math.abs((await height()) - before)).toBeLessThan(1)
  // Se vuelve a añadir y se abre la ficha. La edición de la ficha previa se aplica en el acto.
  await preview.getByRole('button', { name: 'Pendiente', exact: true }).click()
  await preview.getByRole('button', { name: 'Abrir ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Nada' })).toBeVisible()
  await expect(page.getByText('Destino, 2020')).toBeVisible()
  // Y al guardarlo, la BNE corrige las páginas.
  await expect(page.getByText('320', { exact: true })).toBeVisible()
})

test('sin zoom, como una app nativa', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  expect(await page.locator('meta[name=viewport]').getAttribute('content')).toContain('user-scalable=no')
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).touchAction)).toBe('manipulation')
})

test('buscar: la saga sale en la lista de resultados (una sola consulta a Wikidata)', async ({ page }) => {
  const log = await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('dune herbert')
  await expect(page.getByRole('button', { name: /^Dune/ })).toContainText('Saga · Crónicas de Dune · 1')
  expect(log.urls.filter((u) => u.includes('?olid'))).toHaveLength(1)
})

test('buscar: en un móvil estrecho, añadir tampoco cambia la altura', async ({ page }) => {
  await setup(page)
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('dune herbert')
  await page.getByRole('button', { name: /^Dune/ }).click()
  const preview = page.locator('.hit-preview')
  await expect(preview).toContainText('Es la edición en español')
  const height = () => page.locator('.hits li.open').evaluate((li) => li.getBoundingClientRect().height)
  const before = await height()
  await preview.getByRole('button', { name: 'Abandonado', exact: true }).click()
  await expect(preview.getByRole('status')).toContainText('Añadido a Abandonado')
  expect(Math.abs((await height()) - before)).toBeLessThan(1)
})
