/**
 * Ajustes → «Borrar los datos de este dispositivo»: la app queda como recién
 * instalada; con la sincronización activa, antes se desvincula y el servidor
 * (y los otros dispositivos) no cambian.
 */
import { expect, test, type Page } from '@playwright/test'

async function addManual(page: Page, title: string) {
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill(title)
  await page.getByLabel(/^Autor/).fill('Autora')
  await page.getByRole('button', { name: 'Leyendo', exact: true }).click()
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}

const books = (page: Page) =>
  page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const n: number = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').count()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return n
  })

test('sin sincronización: borra todo y la app vuelve a empezar', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await addManual(page, 'Uno')
  await page.goto('/ajustes')
  await page.getByRole('radio', { name: 'Verde' }).click()
  await page.getByRole('button', { name: 'Borrar los datos de este dispositivo' }).click()
  await expect(page.getByText('No se puede deshacer')).toBeVisible()
  await expect(page.getByText('Antes se desvincula')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Exportar una copia antes (JSON) →' })).toBeVisible()
  // Cancelar no borra nada.
  await page.getByRole('button', { name: 'Cancelar' }).click()
  expect(await books(page)).toBe(1)
  await page.getByRole('button', { name: 'Borrar los datos de este dispositivo' }).click()
  await page.locator('.confirm').getByRole('button', { name: 'Borrar los datos de este dispositivo' }).click()
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')
  expect(await books(page)).toBe(0)
  // De lo guardado antes no queda nada: solo la apariencia por defecto, que la app vuelve a apuntar al abrir.
  const left = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter((k) => k.startsWith('incipit')).map((k) => [k, localStorage.getItem(k)])))
  expect(Object.keys(left).filter((k) => k !== 'incipit.appearance')).toEqual([])
  expect(JSON.parse(left['incipit.appearance'] ?? '{}')).toMatchObject({ accent: 'blue' })
})

test('con la sincronización activa: desvincula antes y el servidor conserva los libros', async ({ page, baseURL, playwright }) => {
  const address = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  await page.context().setExtraHTTPHeaders({ 'CF-Connecting-IP': address })
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await addManual(page, 'Uno')
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  const key = (await page.getByTestId('sync-key').innerText()).replace(/\s+/g, '')
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })

  await page.goto('/ajustes')
  await page.getByRole('button', { name: 'Borrar los datos de este dispositivo' }).click()
  await expect(page.getByText('Antes se desvincula de la sincronización')).toBeVisible()
  await page.locator('.confirm').getByRole('button', { name: 'Borrar los datos de este dispositivo' }).click()
  await expect(page.getByText('Tu biblioteca está vacía')).toBeVisible()
  expect(await books(page)).toBe(0)
  // Este dispositivo ya no tiene sesión…
  expect(await page.evaluate(async () => (await fetch('/api/account')).status)).toBe(401)
  await page.goto('/ajustes')
  await expect(page.getByRole('button', { name: /Sincronizar dispositivos/ })).toContainText('Desactivada')
  // …pero el servidor conserva la biblioteca: otro dispositivo entra con la clave y la recibe.
  const other = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL!, 'CF-Connecting-IP': address } })
  expect((await other.post('/api/login/key', { data: { key, device: 'otro' } })).status()).toBe(200)
  const pulled = (await (await other.post('/api/sync', { data: { cursor: 0, changes: [] } })).json()) as { changes: { kind: string; data: { title?: string } }[] }
  expect(pulled.changes.filter((c) => c.kind === 'book').map((c) => c.data.title)).toEqual(['Uno'])
  await other.dispose()
})
