/**
 * Lo que le pasó al usuario el 23-12-2026 con varias pestañas abiertas: otra
 * pestaña de Incipit dejó la base de datos ocupada y, en la visible,
 * «Sincronizar ahora» no hacía nada y desvincular se quedaba en gris para
 * siempre. Aquí otra pestaña mantiene abierta una transacción de IndexedDB y la
 * pestaña visible tiene que avisar (en vez de colgarse) y recuperarse al
 * liberarse.
 */
import { expect, test, type Page } from '@playwright/test'

/** En `page`, abre la base de datos de Incipit y la deja ocupada (una transacción que no termina) hasta `__release()`. */
async function holdDatabase(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const req = indexedDB.open('incipit')
        req.onsuccess = () => {
          const tx = req.result.transaction(['meta', 'books', 'readings', 'settings'], 'readwrite')
          const store = tx.objectStore('meta')
          let stop = false
          ;(window as unknown as { __release: () => void }).__release = () => (stop = true)
          // Peticiones encadenadas sin pausa: la transacción sigue viva mientras no se pare.
          const loop = () => {
            if (!stop) store.get('nada').onsuccess = loop
          }
          loop()
          resolve()
        }
      }),
  )
}

test('con la base de datos ocupada por otra pestaña, avisa en vez de colgarse y se recupera', async ({ browser, baseURL }) => {
  test.setTimeout(90_000)
  const context = await browser.newContext({ baseURL, locale: 'es-ES', extraHTTPHeaders: { 'CF-Connecting-IP': `203.0.113.${Math.floor(Math.random() * 250) + 1}` } })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()

  await page.goto('/nuevo')
  await page.getByLabel('Título').fill('Uno')
  await page.getByLabel(/^Autor/).fill('Autora')
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Uno' })).toBeVisible()
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Ya la he guardado' }).click()
  await page.getByRole('button', { name: 'Ahora no' }).click()
  await expect(page.locator('.sync-status')).toContainText('Sincronizado', { timeout: 10_000 })

  // Otra pestaña ocupa la base de datos.
  const other = await context.newPage()
  await other.goto('/privacidad')
  await holdDatabase(other)

  // «Sincronizar ahora»: se nota al pulsarlo y, como no puede, lo dice.
  const button = page.locator('.sync-status').getByRole('button')
  await button.click()
  await expect(button).toHaveText('Sincronizando…')
  await expect(page.locator('.toast')).toContainText('Otra pestaña de Incipit tiene ocupados los datos', { timeout: 15_000 })
  await expect(page.locator('.sync-status')).toContainText('Otra pestaña de Incipit tiene ocupados los datos')

  // Desvincular: en vez de quedarse en gris, explica qué pasa y deja reintentar.
  await page.getByRole('button', { name: 'Desvincular este dispositivo' }).click()
  await page.getByRole('button', { name: 'Desvincular y dejar los libros aquí' }).click()
  await expect(page.getByRole('alert')).toContainText('Otra pestaña de Incipit', { timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Desvincular y dejar los libros aquí' })).toBeEnabled()

  // Se cierra la otra pestaña (aquí, se libera). Lo que quedó pendiente termina solo (y el dispositivo
  // queda desvinculado); si no, reintentar funciona aunque el servidor ya hubiera cerrado la sesión.
  await other.evaluate(() => (window as unknown as { __release: () => void }).__release())
  await other.close()
  const intro = page.getByRole('button', { name: 'Activar la sincronización' })
  const retry = page.getByRole('button', { name: 'Desvincular y dejar los libros aquí' })
  await expect(intro.or(retry)).toBeVisible({ timeout: 10_000 })
  if (await retry.isVisible()) await retry.click()
  await expect(intro).toBeVisible({ timeout: 10_000 })

  // Y los detalles técnicos lo cuentan.
  await page.getByText('Detalles técnicos').click()
  await expect(page.locator('.sync-details pre')).toContainText('la base de datos local no responde')
  await expect(page.locator('.sync-details pre')).toContainText('desvincular: guardar en local')
  await context.close()
})

test('una pestaña congelada suelta la base de datos y, al volver, la app sigue funcionando', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, locale: 'es-ES' })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Incipit' })).toBeVisible()
  const cdp = await context.newCDPSession(page)
  await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
  await cdp.send('Page.setWebLifecycleState', { state: 'active' })
  // Se cerró al congelarse…
  // …y la siguiente escritura la vuelve a abrir sola.
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill('Después de congelar')
  await page.getByLabel(/^Autor/).fill('Autora')
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Después de congelar' })).toBeVisible()
  await context.close()
})
