/**
 * Los cambios de otro dispositivo aparecen sin recargar a mano. Lo normal (dicho
 * por el usuario el 23-12-2026): «hacer cambios en uno y visitar el otro al
 * rato»; también, los dos a la vista a la vez («hay que actualizar para ver los
 * cambios»). Ninguna prueba recarga la página a mano.
 */
import { expect, test, type Browser, type Page } from '@playwright/test'

async function device(browser: Browser, baseURL: string, ip: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, locale: 'es-ES', extraHTTPHeaders: { 'CF-Connecting-IP': ip } })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  return context.newPage()
}

/** Un móvil con un libro y la sincronización activada, y un portátil vinculado con su clave, los dos en la Biblioteca. */
async function pair(browser: Browser, baseURL: string) {
  const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  const phone = await device(browser, baseURL, ip)
  const laptop = await device(browser, baseURL, ip)

  await phone.goto('/nuevo')
  await phone.getByLabel('Título').fill('Los asquerosos')
  await phone.getByLabel(/^Autor/).fill('Santiago Lorenzo')
  await phone.getByRole('button', { name: 'Leyendo', exact: true }).click()
  await phone.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(phone.getByRole('heading', { name: 'Los asquerosos' })).toBeVisible()
  await phone.goto('/ajustes/sincronizar')
  await phone.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(phone.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  const key = (await phone.getByTestId('sync-key').innerText()).replace(/\s+/g, '')
  await phone.getByRole('button', { name: 'Ya la he guardado' }).click()
  await phone.getByRole('button', { name: 'Ahora no' }).click()

  await laptop.goto('/ajustes/sincronizar')
  await laptop.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await laptop.getByLabel('Código o clave').fill(key)
  await laptop.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(laptop.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible()
  // A la Biblioteca sin recargar (navegación dentro de la app).
  await laptop.getByRole('link', { name: 'Biblioteca' }).click()
  await expect(row(laptop)).toBeVisible()
  await phone.getByRole('link', { name: 'Biblioteca' }).click()
  return { phone, laptop }
}

const row = (page: Page) => page.locator('.now-row').filter({ hasText: 'Los asquerosos' })

/** El móvil anota el progreso; se sube solo 2 s después. */
async function noteProgress(phone: Page, pct: string) {
  await row(phone).getByRole('button', { name: /Anotar por dónde vas|Llevas/ }).click()
  await row(phone).getByRole('spinbutton', { name: 'Porcentaje' }).fill(pct)
  await expect
    .poll(() => phone.evaluate(() => localStorage.getItem('incipit-sync-log') ?? ''), { timeout: 8000 })
    .toMatch(/hecha \(1 subidos/)
}

/** Simula que la pestaña pasa a segundo plano o vuelve (como al cambiar de app en el móvil). */
const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((s) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => s })
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => s === 'hidden' })
    document.dispatchEvent(new Event('visibilitychange'))
  }, state)

test('lo normal: cambias en el móvil y, al rato, abres la app en el portátil', async ({ browser, baseURL }) => {
  const { phone, laptop } = await pair(browser, baseURL!)
  // El portátil cierra la app.
  const context = laptop.context()
  await laptop.close()

  await noteProgress(phone, '40')

  // Al rato la abre otra vez: ve el cambio sin hacer nada.
  const again = await context.newPage()
  await again.goto('/')
  await expect(row(again).locator('.now-pct')).toContainText('40', { timeout: 8000 })
})

test('lo normal, con la app en segundo plano: al volver a ella aparece el cambio', async ({ browser, baseURL }) => {
  const { phone, laptop } = await pair(browser, baseURL!)
  // El portátil (o el otro móvil) se va a otra app: la pestaña queda oculta.
  await setVisibility(laptop, 'hidden')

  await noteProgress(phone, '40')
  // Oculta, no sincroniza (solo lo hace la pestaña que se ve).
  await laptop.waitForTimeout(1000)
  await expect(row(laptop).locator('.now-pct')).toHaveCount(0)

  // Vuelve a la app.
  await setVisibility(laptop, 'visible')
  await expect(row(laptop).locator('.now-pct')).toContainText('40', { timeout: 8000 })
})

test('los dos a la vista: al volver a la ventana del portátil aparece el cambio', async ({ browser, baseURL }) => {
  const { phone, laptop } = await pair(browser, baseURL!)
  await noteProgress(phone, '40')
  // Sin hacer nada, el portátil no se entera todavía (no se ha recargado ni ha vuelto a él).
  await expect(row(laptop).locator('.now-pct')).toHaveCount(0)

  // El usuario vuelve a la ventana del portátil (en escritorio, la pestaña no deja de verse: solo cambia el foco).
  await laptop.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(row(laptop).locator('.now-pct')).toContainText('40', { timeout: 8000 })
})
