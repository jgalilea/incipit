/**
 * Los cambios de otro dispositivo aparecen sin recargar (lo vio el usuario el
 * 23-12-2026: «hay que actualizar para ver los cambios»). Dos dispositivos con
 * la Biblioteca abierta; ninguno recarga la página.
 */
import { expect, test, type Browser, type Page } from '@playwright/test'

async function device(browser: Browser, baseURL: string, ip: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, locale: 'es-ES', extraHTTPHeaders: { 'CF-Connecting-IP': ip } })
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  return context.newPage()
}

test('un cambio en un dispositivo aparece en el otro sin recargar, al volver a su ventana', async ({ browser, baseURL }) => {
  const ip = `203.0.113.${Math.floor(Math.random() * 250) + 1}`
  const phone = await device(browser, baseURL!, ip)
  const laptop = await device(browser, baseURL!, ip)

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
  const laptopRow = laptop.locator('.now-row').filter({ hasText: 'Los asquerosos' })
  await expect(laptopRow).toBeVisible()

  // El móvil anota el progreso; se sube solo 2 s después.
  await phone.getByRole('link', { name: 'Biblioteca' }).click()
  const row = phone.locator('.now-row').filter({ hasText: 'Los asquerosos' })
  await row.getByRole('button', { name: 'Anotar por dónde vas' }).click()
  await row.getByRole('spinbutton', { name: 'Porcentaje' }).fill('40')
  await expect
    .poll(() => phone.evaluate(() => localStorage.getItem('incipit-sync-log') ?? ''), { timeout: 8000 })
    .toMatch(/hecha \(1 subidos/)
  // Sin hacer nada, el portátil no se entera todavía (no se ha recargado ni ha vuelto a él).
  await expect(laptopRow.locator('.now-pct')).toHaveCount(0)

  // El usuario vuelve a la ventana del portátil (en escritorio, la pestaña no deja de verse: solo cambia el foco).
  await laptop.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect(laptopRow.locator('.now-pct')).toContainText('40', { timeout: 8000 })
})
