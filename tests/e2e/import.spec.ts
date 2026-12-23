import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))

async function setup(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  return mockOpenLibrary(page)
}

/** Libros y lecturas tal como están en IndexedDB. */
function dump(page: Page) {
  return page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all = <T>(store: string) =>
      new Promise<T[]>((r) => {
        const q = db.transaction(store).objectStore(store).getAll()
        q.onsuccess = () => r(q.result as T[])
      })
    const books = (await all<Record<string, any>>('books')).filter((b) => !b.deleted)
    const readings = (await all<Record<string, any>>('readings')).filter((r) => !r.deleted)
    db.close()
    return books.map((b) => ({
      title: b.title as string,
      status: b.status as string,
      rating: b.rating as number,
      publisher: b.publisher as string | undefined,
      match: b.match?.state as string,
      confidence: b.match?.confidence as string | undefined,
      language: b.language as string,
      goodreadsIds: b.goodreadsIds as string[],
      review: b.imported?.review as string | undefined,
      series: b.series as string | undefined,
      seriesIndex: b.seriesIndex as string | undefined,
      pages: b.pages as number | undefined,
      countries: b.countries as string[] | undefined,
      enriched: !!b.enrichedAt,
      readings: readings
        .filter((r) => r.bookId === b.id)
        .map((r) => `${r.start ?? '?'}→${r.end ?? '?'}:${r.result}`)
        .sort(),
    }))
  })
}

test('importar el CSV de Goodreads: al momento, en segundo plano y con revisión', async ({ page }) => {
  const log = await setup(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)

  // Resumen previo: el manga se detecta (dos indicios) y va desmarcado.
  const facts = page.locator('.facts')
  await expect(facts).toContainText('Libros6')
  await expect(facts).toContainText('Cómics y manga1')
  await expect(page.getByRole('checkbox', { name: /One Piece/ })).not.toBeChecked()

  await page.getByRole('button', { name: 'Importar 6 libros' }).click()
  await expect(page.getByText('Ya tienes 6 libros más en tu biblioteca')).toBeVisible()

  // Termina la búsqueda en el catálogo (simulado: es rápida).
  await expect(page.locator('.facts')).toContainText('Sin encontrar1', { timeout: 15_000 })
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })

  const books = await dump(page)
  // Las dos entradas de Dune se funden en un libro con dos lecturas.
  expect(books).toHaveLength(5)
  const sombra = books.find((b) => b.goodreadsIds.includes('101'))!
  // La edición de Goodreads era la inglesa de Penguin: se usa la española.
  expect(sombra).toMatchObject({
    title: 'La sombra del viento',
    publisher: 'Planeta',
    rating: 10,
    status: 'read',
    confidence: 'high',
    review: 'Me encantó.\nLa segunda vez, más.',
  })
  expect(sombra.readings).toEqual(['?→2026-01-14:finished', '?→?:finished'])
  const dune = books.find((b) => b.goodreadsIds.includes('102'))!
  expect(dune.goodreadsIds.sort()).toEqual(['102', '107'])
  expect(dune).toMatchObject({ title: 'Dune', publisher: 'Debolsillo', rating: 10, status: 'read' })
  expect(dune.readings).toEqual(['?→2020-03-01:finished', '?→2025-06-01:finished'])
  const hail = books.find((b) => b.goodreadsIds.includes('103'))!
  expect(hail).toMatchObject({ title: 'Proyecto Hail Mary', status: 'reading' })
  expect(hail.readings).toEqual(['?→?:ongoing'])
  expect(books.find((b) => b.goodreadsIds.includes('105'))).toMatchObject({
    match: 'notFound',
    title: 'Un libro que no existe en ningún catálogo',
  })

  // A Open Library solo van título, autor e ISBN.
  expect(log.urls.some((u) => /Regal|encant/i.test(decodeURIComponent(u)))).toBe(false)

  // Revisar: el no encontrado se queda con los datos de Goodreads.
  await page.getByRole('button', { name: /Revisar \(1\)/ }).click()
  await expect(page.getByText('Sin encontrar').first()).toBeVisible()
  await page.getByRole('button', { name: 'Dejarlo así' }).click()
  await expect(page.locator('.review-list li.done')).toHaveCount(1)

  // Idioma por saga: pasar «El cementerio…» al idioma original.
  const saga = page.getByRole('switch', { name: /El cementerio de los libros olvidados/i })
  await expect(saga).toHaveAttribute('aria-checked', 'false')
  await saga.click()
  await expect(saga).toHaveAttribute('aria-checked', 'true')
  await expect
    .poll(async () => (await dump(page)).find((b) => b.goodreadsIds.includes('101'))?.title, { timeout: 15_000 })
    .toBe('The Shadow of the Wind')

  // Reimportar no duplica nada.
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await expect(page.locator('.facts').last()).toContainText('Libros0')
  await expect(page.locator('.facts').last()).toContainText('Ya estaban6')

  // La biblioteca: leyendo, estantes y leídos del año.
  await page.getByRole('link', { name: 'Biblioteca' }).click()
  await expect(page.locator('.now-row')).toContainText('Proyecto Hail Mary')
  await expect(page.getByRole('heading', { name: /Leídos en 2026/ })).toContainText('1')
})

test('importar el JSON de la v1', async ({ page }) => {
  await setup(page)
  await page.goto('/ajustes')
  const v1 = [
    {
      id: 'openlibrary:OL3W',
      ref: { provider: 'openlibrary', id: 'OL3W' },
      title: 'Pedro Páramo',
      authors: ['Juan Rulfo'],
      thumbnail: 'https://covers.openlibrary.org/b/id/3001-M.jpg',
      status: 'leido',
      rating: 5,
      notes: 'Comala.',
      addedAt: '2024-01-02T12:00:00.000Z',
      startedAt: '2024-01-03T12:00:00.000Z',
      finishedAt: '2024-01-05T12:00:00.000Z',
      updatedAt: '2024-01-05T12:00:00.000Z',
      source: 'busqueda',
    },
    {
      id: 'gr:9',
      goodreadsId: '9',
      title: 'Dune',
      authors: ['Frank Herbert'],
      status: 'cancelado',
      rating: 0,
      addedAt: '2023-05-05T12:00:00.000Z',
      updatedAt: '2023-05-05T12:00:00.000Z',
      source: 'goodreads',
    },
  ]
  await page
    .getByLabel(/Importar copia/)
    .setInputFiles({ name: 'incipit-v1.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(v1)) })
  await expect(page.getByRole('status')).toContainText('Copia importada: 2 libros nuevos.')
  await expect.poll(async () => (await dump(page)).every((b) => b.match === 'matched'), { timeout: 15_000 }).toBe(true)
  const books = await dump(page)
  expect(books.find((b) => b.title === 'Pedro Páramo')).toMatchObject({
    status: 'read',
    rating: 10,
    readings: ['2024-01-03→2024-01-05:finished'],
  })
  expect(books.find((b) => b.title === 'Dune')).toMatchObject({ status: 'abandoned', publisher: 'Debolsillo' })

  // Exportar la copia y volver a importarla no duplica nada.
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: /Exportar copia/ }).click()
  const file = await (await download).path()
  await page.getByLabel(/Importar copia/).setInputFiles(file)
  await expect(page.getByRole('status')).toContainText('0 libros nuevos, 2 ya estaban')
})

test('después de emparejar, Wikidata y la BNE completan los libros', async ({ page }) => {
  await setup(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: 'Importar 6 libros' }).click()
  await expect(page.locator('.facts')).toContainText('Sin encontrar1', { timeout: 15_000 })
  // Se completan en segundo plano, sin hacer nada.
  await expect.poll(async () => (await dump(page)).filter((b) => b.enriched).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(4)
  const books = await dump(page)
  const sombra = books.find((b) => b.goodreadsIds.includes('101'))!
  // Saga en español de Wikidata (Goodreads la tenía en minúsculas), páginas de la BNE y país del autor.
  expect(sombra).toMatchObject({ series: 'El Cementerio de los Libros Olvidados', seriesIndex: '1', pages: 569, countries: ['España'] })
  const dune = books.find((b) => b.goodreadsIds.includes('102'))!
  expect(dune).toMatchObject({ series: 'Crónicas de Dune', pages: 784, countries: ['Estados Unidos'] })
  // Hail Mary no está en Wikidata ni en la BNE: se queda como estaba.
  expect(books.find((b) => b.goodreadsIds.includes('103'))).toMatchObject({
    title: 'Proyecto Hail Mary',
    series: undefined,
    countries: undefined,
  })

  // La ficha: sinopsis de la Wikipedia en español, y la de Open Library a un toque.
  await page.goto('/estante/leidos')
  await page.getByRole('link', { name: /La sombra del viento/ }).click()
  await expect(page.getByText('es una novela del escritor español Carlos Ruiz Zafón')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Wikipedia' })).toHaveAttribute('href', 'https://es.wikipedia.org/wiki/La_sombra_del_viento')
  await page.getByRole('button', { name: 'Ver la sinopsis de Open Library' }).click()
  await expect(page.getByText('Barcelona, 1945.')).toBeVisible()
  await expect(page.getByText('El Cementerio de los Libros Olvidados, 1')).toBeVisible()
})
