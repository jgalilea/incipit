/**
 * Lo que la app le pide a Wikidata, medido de extremo a extremo (pedido por el
 * usuario el 24-12-2026, tras el bloqueo de Wikimedia a su Brave):
 * - completar una biblioteca: de 20 en 20, con pausa, y las obras sin enlace todas
 *   juntas por autor y título;
 * - vincular otro dispositivo: ninguna consulta (los libros llegan completados);
 * - un navegador rechazado: lo de fondo no insiste, ni al volver a abrir la app;
 * - y que lo que viaja por la sincronización llegue tal cual (la nota con un salto
 *   de línea al final que daba vueltas sin fin).
 */
import { expect, test, type Browser, type Page, type Route } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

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
  source: 'goodreads',
  match: { state: 'matched', confidence: 'high' },
  ...o,
})

async function importBackup(page: Page, books: unknown[]) {
  await page.goto('/ajustes')
  await page.getByLabel(/Importar copia/).setInputFiles({
    name: 'c.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'incipit-backup', version: 2, exportedAt: '2026-12-24T10:00:00Z', books, readings: [] })),
  })
  await expect(page.getByRole('status')).toContainText('Copia importada')
}

/** Las consultas a Wikidata desde el navegador, con su tipo y su hora. */
function watchWikidata(page: Page) {
  const seen: { kind: string; at: number }[] = []
  page.on('request', (r) => {
    const url = new URL(r.url())
    if (url.hostname !== 'query.wikidata.org' || r.method() !== 'GET') return
    const q = url.searchParams.get('query') ?? ''
    const kind = /wdt:P648 "OL\d+W"/.test(q)
      ? 'una obra'
      : q.includes('?w wdt:P648 ?olid .') && q.includes('schema:about')
        ? 'tanda'
        : q.includes('wdt:P50 ?a') && q.includes('rdfs:label ?l')
          ? 'autores'
          : q.includes('wdt:P136')
            ? 'géneros'
            : /VALUES \?w \{ wd:/.test(q)
            ? 'elementos'
            : 'otra'
    seen.push({ kind, at: Date.now() })
  })
  return seen
}

const enrichedCount = (page: Page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const all: { enrichedAt?: number }[] = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').getAll()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return all.filter((b) => b.enrichedAt).length
  })

test('completar una biblioteca: de 20 en 20, con pausa, y las obras sin enlace juntas por autor y título', async ({ page }) => {
  test.setTimeout(90_000)
  await mockOpenLibrary(page)
  const seen = watchWikidata(page)
  // 25 libros por completar: 2 de Sanderson con enlace directo, 3 sin enlace (se buscan por autor y título)
  // y 20 que Wikidata no tiene. Los de Sanderson van en la primera tanda.
  const books = [
    book({ id: 'a1', title: 'El camino de los reyes', workId: 'OL6W' }),
    book({ id: 'a2', title: 'Juramentada', workId: 'OL7W' }),
    book({ id: 'a3', title: 'Juramentada', workId: 'OL8W' }),
    book({ id: 'a4', title: 'Palabras radiantes', workId: 'OL9W' }),
    book({ id: 'a5', title: 'El ritmo de la guerra', workId: 'OL10W' }),
    ...Array.from({ length: 20 }, (_, i) => book({ id: `z${String(i).padStart(2, '0')}`, title: `Otro ${i}`, authors: ['X'], workId: `OL${3000 + i}W` })),
  ]
  await importBackup(page, books)
  await page.goto('/')
  await expect.poll(() => enrichedCount(page), { timeout: 60_000, intervals: [1000] }).toBe(25)

  const count = (kind: string) => seen.filter((s) => s.kind === kind).length
  // Ninguna consulta suelta por libro: dos tandas (20 + 5), una de obras por autor, una de datos y una de géneros.
  expect(count('una obra')).toBe(0)
  expect(count('tanda')).toBe(2)
  expect(count('autores')).toBe(1)
  expect(count('elementos')).toBe(1)
  expect(count('géneros')).toBe(1)
  expect(seen).toHaveLength(5)
  // Con pausa: al menos 3 s entre consulta y consulta (con un margen por el reloj).
  for (let i = 1; i < seen.length; i++) expect(seen[i]!.at - seen[i - 1]!.at).toBeGreaterThanOrEqual(2900)
  // Y lo encontrado por autor y título llega a los libros: la saga de «Palabras radiantes».
  await page.goto('/estante/pendientes')
  await expect(page.locator('.book-item').filter({ hasText: 'Palabras radiantes' })).toContainText('El archivo de las tormentas · 2')
})

async function device(browser: Browser, baseURL: string, ip: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, locale: 'es-ES', extraHTTPHeaders: { 'CF-Connecting-IP': ip } })
  const page = await context.newPage()
  await mockOpenLibrary(page)
  return page
}

/** Un libro tal como está guardado en el dispositivo. */
const stored = (page: Page, id: string) =>
  page.evaluate(async (bookId) => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const b: { dirty?: number; notes: string } = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').get(bookId)
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return b
  }, id)

/** Activa la sincronización en `page` y devuelve la clave. */
async function activate(page: Page): Promise<string> {
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  const key = (await page.getByTestId('sync-key').innerText()).replace(/\s+/g, '')
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  return key
}

async function link(page: Page, key: string) {
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await page.getByLabel('Código o clave').fill(key)
  await page.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(page.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible()
}

test('vincular otro dispositivo no le pide nada a Wikidata: los libros llegan ya completados', async ({ browser, baseURL }) => {
  const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  const phone = await device(browser, baseURL!, ip)
  await importBackup(phone, [
    book({ id: 'r1', title: 'El camino de los reyes', workId: 'OL6W', series: 'El archivo de las tormentas', seriesIndex: '1', seriesSource: 'wikidata', countries: ['Estados Unidos'], enrichedAt: Date.now() }),
    book({ id: 'r2', title: 'Nada', authors: ['Carmen Laforet'], workId: 'OL5W', countries: ['España'], enrichedAt: Date.now() }),
  ])
  const key = await activate(phone)

  const laptop = await device(browser, baseURL!, ip)
  const seen = watchWikidata(laptop)
  await link(laptop, key)
  await laptop.goto('/estante/pendientes')
  await expect(laptop.locator('.book-item').filter({ hasText: 'El camino de los reyes' })).toContainText('El archivo de las tormentas · 1')
  // Unos segundos con la app abierta (la cola de completar arranca al abrir): ni una consulta.
  await laptop.waitForTimeout(4000)
  expect(seen).toEqual([])
})

test('lo que viaja por la sincronización llega tal cual: una nota con un salto de línea al final, sin dar vueltas', async ({ browser, baseURL }) => {
  const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  const phone = await device(browser, baseURL!, ip)
  await importBackup(phone, [book({ id: 'n1', title: 'Nada', authors: ['Carmen Laforet'], workId: 'OL5W', enrichedAt: Date.now() })])
  const key = await activate(phone)
  const laptop = await device(browser, baseURL!, ip)
  await link(laptop, key)

  // En el móvil, una nota que acaba en salto de línea (como al pulsar Intro al final).
  await phone.goto('/libro/n1')
  const notes = phone.getByRole('textbox', { name: 'Notas' })
  await notes.fill('Andrea llega a Barcelona.\n')
  // Guardada y subida (ya no pendiente).
  await expect.poll(() => stored(phone, 'n1'), { timeout: 15_000 }).toMatchObject({ notes: 'Andrea llega a Barcelona.\n', dirty: 0 })

  // El portátil la recibe al volver a su ventana, entera y en una sola sincronización.
  let requests = 0
  laptop.on('request', (r) => r.url().endsWith('/api/sync') && requests++)
  await laptop.goto('/libro/n1')
  await expect(laptop.getByRole('textbox', { name: 'Notas' })).toHaveValue('Andrea llega a Barcelona.\n', { timeout: 10_000 })
  await laptop.waitForTimeout(3000)
  expect(requests).toBeLessThanOrEqual(2)
  expect(await stored(laptop, 'n1')).toMatchObject({ notes: 'Andrea llega a Barcelona.\n', dirty: 0 })
})

// Dos formas de rechazo: un 403 que la página puede leer y, como al Brave del usuario, uno sin cabeceras de
// CORS (la página solo ve «Failed to fetch»; tercera revisión independiente: el 403 simulado sí se leía, y
// sin CORS lo de fondo preguntaba cuatro veces en tres minutos).
for (const [label, reject] of [
  ['403 legible', (route: Route) => route.fulfill({ status: 403, contentType: 'text/html', body: 'Automated SPARQL traffic…' })],
  ['sin CORS', (route: Route) => route.abort('failed')],
] as const)
test(`un navegador que Wikidata rechaza (${label}): lo de fondo pregunta una vez y para, también al volver a abrir la app`, async ({ page }) => {
  await mockOpenLibrary(page)
  let direct = 0
  let viaServer = 0
  await page.route('https://query.wikidata.org/**', (route) => (direct++, reject(route)))
  page.on('request', (r) => r.url().endsWith('/api/wikidata') && viaServer++)
  await importBackup(
    page,
    Array.from({ length: 10 }, (_, i) => book({ id: `p${i}`, title: `Pendiente ${i}`, authors: ['X'], workId: `OL${4000 + i}W` })),
  )
  await page.goto('/')
  await expect.poll(() => direct, { timeout: 10_000 }).toBe(1)
  await page.waitForTimeout(5000)
  // Una sola consulta: la cola se para, y lo de fondo nunca va por el servidor.
  expect(direct).toBe(1)
  expect(viaServer).toBe(0)
  await expect(page.getByText(/Completando \d+ libros con Wikidata/)).toHaveCount(0)
  // Al volver a abrir la app (la hora del rechazo se recuerda): ni una más.
  await page.reload()
  await page.waitForTimeout(4000)
  expect(direct).toBe(1)
  expect(viaServer).toBe(0)
  expect(await enrichedCount(page)).toBe(0)
})

test('recargar con una consulta de fondo en marcha no cuenta como rechazo de Wikidata', async ({ page }) => {
  await mockOpenLibrary(page)
  // Wikidata lenta: la consulta de fondo sigue en marcha al recargar (el navegador la corta).
  await page.route('https://query.wikidata.org/**', async (route) => {
    await new Promise((r) => setTimeout(r, 5_000))
    return route.fallback().catch(() => undefined)
  })
  await importBackup(
    page,
    Array.from({ length: 10 }, (_, i) => book({ id: `l${i}`, title: `Lenta ${i}`, authors: ['X'], workId: `OL${5000 + i}W` })),
  )
  await page.goto('/')
  await expect(page.getByText(/Completando 10 libros con Wikidata/)).toBeVisible({ timeout: 10_000 })
  await page.reload()
  // Si contara como rechazo, durante una hora lo del usuario iría por el servidor y lo de fondo no completaría nada.
  expect(await page.evaluate(() => localStorage.getItem('incipit.wikidataPorServidor'))).toBeNull()
  await expect(page.getByText(/Completando 10 libros con Wikidata/)).toBeVisible({ timeout: 10_000 })
})
