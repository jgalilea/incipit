/**
 * En el ordenador (23-12-2026), al tocar la saga de un libro no salía la búsqueda
 * por saga, y en Buscar las sagas no llegaban. La cola que completa la biblioteca
 * en segundo plano tenía ocupados los dos huecos de Wikidata (en un dispositivo
 * recién vinculado, sin caché, cientos de consultas). Aquí, en pantalla de
 * escritorio, esa cola se queda colgada esperando a Wikidata, y lo que pide el
 * usuario tiene que llegar igual.
 */
import { expect, test } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false, deviceScaleFactor: 1 })

const book = (o: Record<string, unknown>) => ({
  updatedAt: 1,
  deleted: 0,
  editionPinned: false,
  language: 'es',
  authors: ['Brandon Sanderson'],
  status: 'toRead',
  rating: 0,
  notes: '',
  progressUnit: null,
  addedAt: '2026-01-01',
  source: 'search',
  match: { state: 'matched', confidence: 'high' },
  ...o,
})

test('con la cola de fondo atascada en Wikidata, la saga de la ficha abre la búsqueda por saga', async ({ page }) => {
  await mockOpenLibrary(page)
  // Wikidata no contesta a la cola de fondo (las consultas de una obra: completar un libro).
  let stuck = 0
  await page.route('https://query.wikidata.org/**', async (route) => {
    const q = new URL(route.request().url()).searchParams.get('query') ?? ''
    // Las de completar: una obra (por enlace) o varias a la vez (de 20 en 20).
    if (/wdt:P648 "OL\d+W"|\?w wdt:P648 \?olid \./.test(q)) {
      stuck++
      await new Promise((r) => setTimeout(r, 25_000))
    }
    return route.fallback()
  })

  // Una biblioteca con 30 libros sin completar (la cola los repasa) y uno de la saga, ya completado.
  const books = [
    ...Array.from({ length: 30 }, (_, i) => book({ id: `p${i}`, title: `Pendiente ${i}`, workId: `OL${1000 + i}W` })),
    book({
      id: 'reyes',
      title: 'El camino de los reyes',
      workId: 'OL6W',
      series: 'El archivo de las tormentas',
      seriesIndex: '1',
      seriesSource: 'wikidata',
      enrichedAt: Date.now(),
    }),
  ]
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-23T10:00:00Z', books, readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')

  // Al abrir la app, la cola empieza y se queda esperando a Wikidata.
  await page.goto('/libro/reyes')
  await expect.poll(() => stuck, { timeout: 10_000 }).toBeGreaterThan(0)

  // Tocar la saga: la búsqueda sale ordenada por saga y con los tomos que faltaban, aunque la cola siga atascada.
  await page.getByRole('link', { name: 'El archivo de las tormentas' }).click()
  await expect(page).toHaveURL(/\/buscar\?q=El(%20|\+)archivo/)
  await expect(page.getByRole('searchbox')).toHaveValue('El archivo de las tormentas')
  const sort = page.getByRole('group', { name: 'Ordenar resultados' }).getByRole('button', { name: /Saga/ })
  await expect(sort).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 })
  await expect(page.locator('.hits li').filter({ hasText: 'El ritmo de la guerra' })).toContainText('El archivo de las tormentas · 4')
  // La cola solo ocupa uno de los dos huecos de Wikidata.
  expect(stuck).toBeLessThanOrEqual(1)
})

test('lo añadido desde Buscar tiene en la ficha la saga que decía la lista, aunque completarlo no responda', async ({ page }) => {
  await mockOpenLibrary(page)
  await page.route('https://query.wikidata.org/**', async (route) => {
    const q = new URL(route.request().url()).searchParams.get('query') ?? ''
    // Completar el libro (y la ficha previa) no reciben respuesta de Wikidata; la lista, sí.
    if (/wdt:P648 "OL\d+W"/.test(q)) await new Promise((r) => setTimeout(r, 25_000))
    return route.fallback()
  })
  await page.goto('/buscar')
  await page.getByRole('searchbox', { name: 'Busca por título, autor o ISBN' }).fill('el camino de los reyes')
  const hit = page.locator('.hits li').filter({ hasText: 'El camino de los reyes' })
  await expect(hit).toContainText('Saga · El archivo de las tormentas · 1')
  await hit.locator('.hit').click()
  await page.getByRole('button', { name: 'Leyendo', exact: true }).click()
  await page.locator('.hit-preview').getByRole('button', { name: 'Abrir ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'El camino de los reyes' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'El archivo de las tormentas' })).toBeVisible()
  await expect(page.locator('.book-data')).toContainText('El archivo de las tormentas, 1')
})

/** Una biblioteca con dos tomos de la saga, ya completados (la cola de fondo no pregunta nada). */
async function twoVolumes(page: import('@playwright/test').Page) {
  const books = [
    book({ id: 'reyes', title: 'El camino de los reyes', workId: 'OL6W', series: 'El archivo de las tormentas', seriesIndex: '1', seriesSource: 'wikidata', enrichedAt: Date.now() }),
    book({ id: 'jura', title: 'Juramentada', workId: 'OL7W', series: 'El archivo de las tormentas', seriesIndex: '3', seriesSource: 'wikidata', enrichedAt: Date.now() }),
  ]
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-23T10:00:00Z', books, readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
}

/** Así respondía Wikimedia al Brave del ordenador del usuario (23-12-2026): el navegador solo ve «Failed to fetch». */
const REJECTED = { status: 403, contentType: 'text/html', body: '<title>Wikimedia Error</title>Automated SPARQL traffic…' }

test('plan B: con Wikidata rechazando al navegador (403 sin CORS), las sagas llegan a través del servidor y no se insiste', async ({ page }) => {
  await mockOpenLibrary(page)
  let direct = 0
  let viaServer = 0
  await page.route('https://query.wikidata.org/**', (route) => (direct++, route.fulfill(REJECTED)))
  page.on('request', (r) => r.url().endsWith('/api/wikidata') && viaServer++)
  await twoVolumes(page)

  await page.goto('/libro/reyes')
  await page.getByRole('link', { name: 'El archivo de las tormentas' }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('El archivo de las tormentas')
  // Las sagas de Wikidata, también la del tomo que no tienes y que la búsqueda no devolvía.
  const sort = page.getByRole('group', { name: 'Ordenar resultados' }).getByRole('button', { name: /Saga/ })
  await expect(sort).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 })
  await expect(page.locator('.hits li').filter({ hasText: 'El ritmo de la guerra' })).toContainText('El archivo de las tormentas · 4')
  await expect(page.getByText(/Las sagas no se pueden cargar/)).toHaveCount(0)
  // Una sola vez directo: después, todo por el servidor (se recuerda una hora).
  expect(direct).toBe(1)
  expect(viaServer).toBeGreaterThanOrEqual(2)
  // Otra búsqueda: ni una más a Wikidata desde el navegador.
  await page.getByRole('searchbox').fill('dune')
  await expect(page.locator('.hits li').filter({ hasText: 'Dune' }).first()).toContainText('Saga · Crónicas de Dune · 1')
  expect(direct).toBe(1)
})

test('si Wikidata tampoco responde al servidor: lo dice, no insiste y la saga de un libro guardado busca por saga igual', async ({ page }) => {
  await mockOpenLibrary(page)
  let requests = 0
  await page.route('https://query.wikidata.org/**', (route) => (requests++, route.fulfill(REJECTED)))
  await page.route('**/api/wikidata', (route) => (requests++, route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"busy"}' })))
  await twoVolumes(page)

  await page.goto('/libro/reyes')
  await page.getByRole('link', { name: 'El archivo de las tormentas' }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('El archivo de las tormentas')
  await expect(page.getByText('Las sagas no se pueden cargar ahora: Wikidata no responde.')).toBeVisible({ timeout: 10_000 })
  // Con la saga de los libros guardados: ordenada por saga y con su número.
  const sort = page.getByRole('group', { name: 'Ordenar resultados' }).getByRole('button', { name: /Saga/ })
  await expect(sort).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.hits .hit b').first()).toHaveText('El camino de los reyes')
  await expect(page.locator('.hits li').filter({ hasText: 'Juramentada' }).first()).toContainText('El archivo de las tormentas · 3')
  // Sin insistir: dos consultas (por enlace y por título), cada una directa una vez y por el servidor otra.
  await page.waitForTimeout(3000)
  expect(requests).toBeLessThanOrEqual(4)
})

test('avisos de Wikidata lenta: la Biblioteca mientras completa libros, y Buscar si las sagas tardan', async ({ page }) => {
  await mockOpenLibrary(page)
  // Wikidata tarda 5 s en todo lo de completar (de 20 en 20) y en las sagas de Buscar.
  await page.route('https://query.wikidata.org/**', async (route) => {
    await new Promise((r) => setTimeout(r, 5_000))
    return route.fallback()
  })
  const books = Array.from({ length: 10 }, (_, i) => book({ id: `p${i}`, title: `Pendiente ${i}`, workId: `OL${1000 + i}W` }))
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-23T10:00:00Z', books, readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
  await page.goto('/')
  await expect(page.getByText(/Completando 10 libros con Wikidata/)).toBeVisible({ timeout: 10_000 })
  await expect(page.getByText(/Va despacio a propósito, para no saturarla/)).toBeVisible()

  await page.goto('/buscar?q=dune')
  await expect(page.locator('.hits li').first()).toBeVisible()
  // Con cualquier orden (aquí, relevancia): a los 3 s, el aviso.
  await expect(page.getByText('Buscando las sagas en Wikidata, que va lenta…')).toBeVisible({ timeout: 6_000 })
  await expect(page.locator('.hits li').filter({ hasText: 'Dune' }).first()).toContainText('Saga · Crónicas de Dune · 1', { timeout: 15_000 })
  await expect(page.getByText('Buscando las sagas en Wikidata, que va lenta…')).toHaveCount(0)
})
