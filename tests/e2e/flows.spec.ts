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
  // El género que tendrá, antes de añadirlo (el de la BNE: Wikidata no lo tiene).
  await expect(preview.locator('.hit-genres')).toContainText('Narrativa')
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

test('buscar: ordenar los resultados, saga heredada y estante tras añadir', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('sanderson')
  const titles = () => page.locator('.hits .hit b').allTextContents()
  const sort = page.getByRole('group', { name: 'Ordenar resultados' })
  await expect(sort.getByRole('button', { name: 'Relevancia' })).toHaveAttribute('aria-pressed', 'true')
  // La «Juramentada» repetida (sin enlace en Wikidata) hereda la saga de su gemela.
  await expect(page.locator('.hits li').filter({ hasText: '2023' })).toContainText('Saga · El archivo de las tormentas · 3')
  // «Palabras radiantes» no tiene enlace directo: se encuentra por título y autor sin abrirla.
  await expect(page.locator('.hits li').filter({ hasText: 'Palabras radiantes' })).toContainText('El archivo de las tormentas · 2')
  await sort.getByRole('button', { name: 'A–Z' }).click()
  expect(await titles()).toEqual([
    'El camino de los reyes',
    'Juramentada',
    'Juramentada',
    'Palabras radiantes',
    'Rytm Wojny I',
    'Words of Radiance',
  ])
  // Tocar otra vez el orden activo lo invierte.
  await sort.getByRole('button', { name: /A–Z/ }).click()
  await expect(sort.getByRole('button', { name: 'A–Z, de la Z a la A' })).toBeVisible()
  expect(await titles()).toEqual([
    'Words of Radiance',
    'Rytm Wojny I',
    'Palabras radiantes',
    'Juramentada',
    'Juramentada',
    'El camino de los reyes',
  ])
  await sort.getByRole('button', { name: 'Año' }).click()
  await expect(page.locator('.hits li').first()).toContainText('2010')
  await sort.getByRole('button', { name: /Año/ }).click()
  await expect(page.locator('.hits li').first()).toContainText('2023')
  await sort.getByRole('button', { name: 'Saga' }).click()
  // (Aquí los dos últimos no tienen saga: no se busca la saga, sino el autor. Van al final.)
  expect(await titles()).toEqual([
    'El camino de los reyes',
    'Palabras radiantes',
    'Juramentada',
    'Juramentada',
    'Rytm Wojny I',
    'Words of Radiance',
  ])
  await sort.getByRole('button', { name: /Saga/ }).click()
  await expect(page.locator('.hits li').first()).toContainText('Juramentada')
  // Sin saga, siempre al final, también al revés.
  expect(await titles()).toEqual([
    'Juramentada',
    'Juramentada',
    'Palabras radiantes',
    'El camino de los reyes',
    'Rytm Wojny I',
    'Words of Radiance',
  ])
  await sort.getByRole('button', { name: /Saga/ }).click()

  // Tras añadir y cerrar el detalle, el resultado dice en qué estante está (sin recargar).
  const first = page.getByRole('button', { name: /^El camino de los reyes/ })
  await first.click()
  await page.locator('.hit-preview').getByRole('button', { name: 'Pendiente', exact: true }).click()
  await expect(page.locator('.hit-added')).toContainText('Añadido a Pendiente')
  await first.click()
  await expect(first).toContainText('En tu biblioteca · Pendiente')
})

test('ficha: el autor y la saga buscan por ese término', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await addFromSearch(page, 'sombra viento', 'La sombra del viento', 'Leído')
  await page.locator('.hit-preview').getByRole('button', { name: 'Abrir ficha' }).click()
  await page.getByRole('link', { name: 'Carlos Ruiz Zafón' }).click()
  await expect(page).toHaveURL(/\/buscar\?q=Carlos/)
  await expect(page.getByRole('searchbox')).toHaveValue('Carlos Ruiz Zafón')
  await expect(page.getByRole('button', { name: /La sombra del viento/ })).toBeVisible()
  await page.goBack()
  await page.getByRole('link', { name: 'El Cementerio de los Libros Olvidados' }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('El Cementerio de los Libros Olvidados')
})

test('importación: los dudosos y los de datos incompletos se marcan y llevan a Revisar', async ({ page }) => {
  await setup(page)
  const books = [
    {
      id: 'a',
      title: 'Dudoso',
      match: { state: 'matched', confidence: 'medium', sourceTitle: 'Dudoso (Goodreads)' },
      pages: 100,
      coverId: 1,
      workId: 'OL90W',
      enrichedAt: 1,
    },
    { id: 'b', title: 'Sin páginas', match: { state: 'matched', confidence: 'high' }, coverId: 1, workId: 'OL91W', enrichedAt: 1 },
    { id: 'c', title: 'Completo', match: { state: 'matched', confidence: 'high' }, pages: 10, coverId: 1, workId: 'OL92W', enrichedAt: 1 },
  ].map((b) => ({
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    authors: ['X'],
    status: 'toRead',
    rating: 0,
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'goodreads',
    ...b,
  }))
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-21T10:00:00Z', books, readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.goto('/')
  const notice = page.getByRole('link', { name: /Por revisar/ })
  await expect(notice).toContainText('1 dudoso · 1 con datos incompletos')
  // En el estante, cada uno con su etiqueta.
  await page.getByRole('link', { name: /Pendientes/ }).click()
  await expect(page.locator('.book-item').filter({ hasText: 'Dudoso' })).toContainText('Dudoso')
  await expect(page.locator('.book-item').filter({ hasText: 'Sin páginas' })).toContainText('Faltan datos')
  await expect(page.locator('.book-item').filter({ hasText: 'Completo' }).locator('.check-tag')).toHaveCount(0)
  // Todas las filas miden lo mismo, tengan aviso o no.
  const heights = await page.locator('.book-item').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)))
  expect(new Set(heights).size, `alturas: ${heights.join(', ')}`).toBe(1)
  // En la ficha: «Dejarlo así» quita el aviso.
  await page.locator('.book-item').filter({ hasText: 'Sin páginas' }).click()
  await expect(page.getByRole('note')).toContainText('Faltan las páginas.')
  await page.getByRole('button', { name: 'Dejarlo así' }).click()
  await expect(page.getByRole('note')).toHaveCount(0)
  // Revisar: el dudoso sigue ahí.
  await page.goto('/revisar')
  await expect(page.locator('.review-list').first()).toContainText('Dudoso')
})

test('buscar una saga la completa con los tomos que Open Library no devuelve', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('el archivo de las tormentas')
  // Se ordena solo por tomo, y aparece el 4 (que la búsqueda no devolvía), sacado de Wikidata, con su
  // título en español (Open Library solo tenía la polaca) y sin repetir el 2 («Words of Radiance»).
  await expect(page.getByRole('group', { name: 'Ordenar resultados' }).getByRole('button', { name: /Saga/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  const ritmo = page.locator('.hits li').filter({ hasText: 'El ritmo de la guerra' })
  await expect(ritmo).toContainText('El archivo de las tormentas · 4')
  await expect(page.locator('.hits .hit b')).toHaveText([
    'El camino de los reyes',
    'Palabras radiantes',
    'Juramentada',
    'Juramentada',
    'El ritmo de la guerra',
  ])
})

test('buscar: el autor y la saga del detalle de un resultado buscan por ese término, y «atrás» vuelve', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  const box = page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' })
  await box.fill('juramentada')
  await page.locator('.hits .hit').first().click()
  const preview = page.locator('.hit-preview')
  await preview.getByRole('link', { name: 'El archivo de las tormentas' }).click()
  await expect(box).toHaveValue('El archivo de las tormentas')
  await expect(page.locator('.hits li').filter({ hasText: 'El ritmo de la guerra' })).toBeVisible()
  await page.goBack()
  await expect(box).toHaveValue('juramentada')
  await page.locator('.hits .hit').first().click()
  await page.locator('.hit-preview').getByRole('link', { name: 'Brandon Sanderson' }).click()
  await expect(box).toHaveValue('Brandon Sanderson')
  await expect(page.locator('.hits li')).toHaveCount(6)
})

test('buscar: elegir la edición en el detalle antes de añadirla', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('nada laforet')
  await page.getByRole('button', { name: /^Nada/ }).click()
  const preview = page.locator('.hit-preview')
  await expect(preview).toContainText('Destino, 2020')
  // La lista de ediciones se cierra con la «×».
  await preview.getByRole('button', { name: 'Cambiar edición' }).click()
  await preview.getByRole('button', { name: 'Cerrar la lista de ediciones' }).click()
  await expect(preview.locator('.edition-picker')).toHaveCount(0)
  await preview.getByRole('button', { name: 'Cambiar edición' }).click()
  await preview.locator('.edition-picker .hit').filter({ hasText: 'Booket' }).click()
  // La ficha previa pasa a ser la de la edición elegida…
  await expect(preview).toContainText('Booket, 2015')
  await expect(preview).toContainText('304')
  await expect(preview).toContainText('Edición elegida por ti')
  // …se puede volver a la automática…
  await preview.getByRole('button', { name: 'Volver a la automática' }).click()
  await expect(preview).toContainText('Destino, 2020')
  await preview.getByRole('button', { name: 'Cambiar edición' }).click()
  await preview.locator('.edition-picker .hit').filter({ hasText: 'Booket' }).click()
  // …y al añadir se guarda esa, fijada (la BNE no la cambia: no tiene su ISBN).
  await preview.getByRole('button', { name: 'Leído', exact: true }).click()
  await preview.getByRole('button', { name: 'Abrir ficha' }).click()
  await expect(page.getByText('Booket, 2015')).toBeVisible()
  await expect(page.getByText('Edición elegida por ti')).toBeVisible()
})

test('estante: ordenar por nota, de mayor a menor y al revés', async ({ page }) => {
  await setup(page)
  const books = [
    ['a', 'Siete', 7],
    ['b', 'Sin nota', 0],
    ['c', 'Nueve', 9],
  ].map(([id, title, rating]) => ({
    id,
    title,
    rating,
    updatedAt: 1,
    deleted: 0,
    editionPinned: false,
    language: 'es',
    authors: ['X'],
    status: 'read',
    notes: '',
    progressUnit: null,
    addedAt: '2026-01-01',
    source: 'manual',
    pages: 100,
  }))
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-21T10:00:00Z', books, readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.goto('/estante/leidos')
  const sort = page.getByRole('group', { name: 'Ordenar' })
  await sort.getByRole('button', { name: 'Nota' }).click()
  await expect(page.locator('.book-item b')).toHaveText(['Nueve', 'Siete', 'Sin nota'])
  await sort.getByRole('button', { name: /Nota/ }).click()
  await expect(sort.getByRole('button', { name: 'Nota, de menor a mayor nota' })).toBeVisible()
  await expect(page.locator('.book-item b')).toHaveText(['Siete', 'Nueve', 'Sin nota'])
  // Cuadrícula: solo portadas, con la nota en una esquina; se recuerda al volver.
  await page.getByRole('button', { name: 'Ver en cuadrícula' }).click()
  await expect(page.locator('.book-item')).toHaveCount(0)
  await expect(page.locator('.shelf-grid li')).toHaveCount(3)
  await expect(page.locator('.shelf-grid .cover-rating')).toHaveText(['7', '9'])
  await expect(page.getByRole('link', { name: /^Nueve, .*9 de 10/ })).toBeVisible()
  await page.reload()
  await expect(page.locator('.shelf-grid li')).toHaveCount(3)
  await page.getByRole('button', { name: 'Ver en lista' }).click()
  await expect(page.locator('.book-item')).toHaveCount(3)
  // Caben los cinco órdenes y el botón de vista sin ensanchar la página, también en un móvil estrecho.
  await page.setViewportSize({ width: 320, height: 700 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('buscar: la «×» cierra el detalle de un resultado', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('dune herbert')
  const hit = page.getByRole('button', { name: /^Dune/ })
  await hit.click()
  await expect(page.locator('.hit-preview')).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar el detalle' }).click()
  await expect(page.locator('.hit-preview')).toHaveCount(0)
  await expect(hit).toHaveAttribute('aria-expanded', 'false')
})

test('ficha: quitar de la biblioteca sin entrar a editar, y deshacer', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await addFromSearch(page, 'dune herbert', 'Dune', 'Leído')
  await page.locator('.hit-preview').getByRole('button', { name: 'Abrir ficha' }).click()
  await page.getByRole('button', { name: 'Quitar de la biblioteca' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Incipit' })).toBeVisible()
  await expect(page.getByRole('status')).toContainText('«Dune» eliminado')
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await page
    .getByRole('link', { name: /Leídos/ })
    .first()
    .click()
  await expect(page.getByRole('link', { name: /Dune/ })).toBeVisible()
})

test('si una pantalla falla, se explica y se puede salir (no queda en blanco)', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  // Un libro dañado metido directamente en IndexedDB (sin pasar por la limpieza de copias).
  await page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    await new Promise((r) => {
      const tx = db.transaction('books', 'readwrite')
      tx.objectStore('books').put({
        id: 'roto',
        title: 'Roto',
        authors: 'no es una lista',
        status: 'toRead',
        deleted: 0,
        updatedAt: 1,
        rating: 0,
        notes: '',
        addedAt: '2026-01-01',
        source: 'manual',
        editionPinned: false,
        language: 'es',
        progressUnit: null,
      })
      tx.oncomplete = r
    })
    db.close()
  })
  await page.goto('/estante/pendientes')
  await expect(page.getByRole('alert')).toContainText('Algo ha fallado')
  await expect(page.getByRole('button', { name: 'Guardar una copia de mis datos' })).toBeVisible()
  // Las demás pantallas siguen funcionando.
  await page.getByRole('link', { name: 'Volver a la biblioteca' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Incipit' })).toBeVisible()
  // (La dirección mal codificada, «/libro/%E0», la cubre la prueba del router: el servidor de pruebas la rechaza antes.)
})

test('las notas escritas justo antes de cerrar la app no se pierden', async ({ page }) => {
  await setup(page)
  await page.goto('/')
  await addFromSearch(page, 'dune herbert', 'Dune', 'Leído')
  await page.locator('.hit-preview').getByRole('button', { name: 'Abrir ficha' }).click()
  await page.getByRole('textbox', { name: 'Notas' }).fill('Releer el apéndice de ecología')
  // Recargar enseguida (antes del guardado diferido de 600 ms): al ocultarse la página se guarda.
  await page.reload()
  await expect(page.getByRole('textbox', { name: 'Notas' })).toHaveValue('Releer el apéndice de ecología')
})

test('autores en otro alfabeto: romanizados (sin traducir) en la lista, la ficha previa y el libro', async ({ page }) => {
  await setup(page)
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('guerra y paz')
  const hit = page.locator('.hits li').filter({ hasText: 'Guerra y paz' })
  await expect(hit).toContainText('Leo Tolstoy')
  await expect(hit).not.toContainText('Лев')
  await hit.locator('.hit').click()
  const preview = page.locator('.hit-preview')
  await expect(preview.getByRole('link', { name: 'Leo Tolstoy' })).toBeVisible()
  await page.getByRole('button', { name: 'Pendiente', exact: true }).click()
  await expect(page.locator('.hit-added')).toContainText('Añadido a Pendiente')
  await preview.getByRole('button', { name: 'Abrir ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Guerra y paz' })).toBeVisible()
  await expect(page.locator('.book-data')).toContainText('Leo Tolstoy')
  await expect(page.locator('.book-data')).not.toContainText('Лев')
})
