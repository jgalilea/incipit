/**
 * Sincronizar dispositivos de punta a punta: dos «dispositivos» (dos contextos
 * de Chromium, cada uno con su IndexedDB y sus cookies) contra el Worker de
 * verdad (workerd con D1 local, servido por `vite preview`).
 *
 * Activar la sincronización en el móvil, vincular la tableta con el código del
 * QR, ver que las bibliotecas se juntan y que los cambios viajan, entrar con
 * passkey (autenticador virtual de Chromium), desvincular y borrar los datos
 * del servidor.
 */
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'

const ip = () => `203.0.113.${Math.floor(Math.random() * 250) + 1}`

async function deviceContext(browser: Browser, baseURL: string, address: string): Promise<{ context: BrowserContext; page: Page }> {
  // En local el Worker respeta CF-Connecting-IP: una IP por prueba para no chocar con el límite de entradas.
  const context = await browser.newContext({ baseURL, locale: 'es-ES', timezoneId: 'Europe/Madrid', extraHTTPHeaders: { 'CF-Connecting-IP': address } })
  // Sin red de verdad: lo que no sea de la app (catálogos, portadas) no responde.
  await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  const page = await context.newPage()
  return { context, page }
}

async function addManual(page: Page, title: string, author: string, status: 'Leyendo' | 'Pendiente' | 'Leído') {
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill(title)
  await page.getByLabel(/^Autor/).fill(author)
  await page.getByRole('button', { name: status, exact: true }).click()
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByRole('heading', { name: title })).toBeVisible()
}

async function shelfTitles(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const books: { title: string; deleted: number }[] = await new Promise((r) => {
      const q = db.transaction('books').objectStore('books').getAll()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    return books
      .filter((b) => !b.deleted)
      .map((b) => b.title)
      .sort()
  })
}

test('activar, vincular con el código del QR, cambios que viajan, desvincular y borrar', async ({ browser, baseURL }) => {
  const address = ip()
  const { context: phoneCtx, page: phone } = await deviceContext(browser, baseURL!, address)
  const { context: tabletCtx, page: tablet } = await deviceContext(browser, baseURL!, address)

  // El móvil tiene un libro; la tableta, otro.
  await addManual(phone, 'Los asquerosos', 'Santiago Lorenzo', 'Leyendo')
  await addManual(tablet, 'Nada', 'Carmen Laforet', 'Leído')

  // Ajustes → «Sincronizar dispositivos»: sin activar.
  await phone.goto('/ajustes')
  const row = phone.getByRole('button', { name: /Sincronizar dispositivos/ })
  await expect(row).toContainText('Desactivada')
  await row.click()
  await expect(phone.getByRole('heading', { name: 'Sincronizar' })).toBeVisible()
  // La interfaz no habla de «cuenta».
  await expect(phone.locator('main')).not.toContainText(/cuenta/i)

  // Activar: la clave, y la oferta de passkey (ahora no).
  await phone.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(phone.getByRole('heading', { name: 'Tu clave' })).toBeVisible()
  const key = (await phone.getByTestId('sync-key').innerText()).replace(/\s+/g, '')
  expect(key).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/)
  await phone.getByRole('button', { name: 'Ya la he guardado' }).click()
  await phone.getByRole('button', { name: 'Ahora no' }).click()
  await expect(phone.locator('.sync-status')).toContainText('Sincronizado')

  // QR con el código de un solo uso.
  await phone.getByRole('button', { name: 'Mostrar QR' }).click()
  await expect(phone.getByRole('img', { name: 'QR para vincular otro dispositivo' })).toBeVisible()
  const code = (await phone.getByTestId('link-code').innerText()).trim()
  expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/)
  await expect(phone.getByText(/Caduca en \d:\d\d/)).toBeVisible()

  // La tableta se vincula escribiendo el código (en minúsculas): las bibliotecas se juntan.
  await tablet.goto('/ajustes/sincronizar')
  await tablet.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await expect(tablet.getByText('El libro de este dispositivo se junta con los de tus otros dispositivos')).toBeVisible()
  await tablet.getByLabel('Código o clave').fill(code.toLowerCase())
  await tablet.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(tablet.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible()
  await expect(tablet.locator('.sync-status')).toContainText('Sincronizado')
  await expect.poll(() => shelfTitles(tablet)).toEqual(['Los asquerosos', 'Nada'])
  // La tableta entró con un código: no conoce la clave.
  await expect(tablet.getByText('Este dispositivo no conoce la clave')).toBeVisible()
  // Y el móvil ve que alguien usó su código.
  await expect(phone.getByText(/✓ .* vinculado\./)).toBeVisible({ timeout: 10_000 })
  await expect(phone.getByText('Dispositivos').locator('..')).toContainText('2')

  // El móvil recibe el libro de la tableta.
  await phone.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await expect.poll(() => shelfTitles(phone)).toEqual(['Los asquerosos', 'Nada'])

  // Un cambio en el móvil (progreso) llega a la tableta al volver a la app.
  await phone.goto('/')
  await expect(phone.locator('.sync-mark')).toHaveText('Sincronizado')
  const nowRow = phone.locator('.now-row').filter({ hasText: 'Los asquerosos' })
  await nowRow.getByRole('button', { name: 'Anotar por dónde vas' }).click()
  await nowRow.getByRole('spinbutton', { name: 'Porcentaje' }).fill('40')
  await expect(nowRow.getByRole('slider', { name: 'Por dónde vas' })).toHaveAttribute('aria-valuenow', '40')
  // Se sube 2 s después del cambio.
  await expect(phone.locator('.sync-mark')).toHaveText('Sincronizado', { timeout: 10_000 })
  await phone.waitForTimeout(2500)
  await expect(phone.locator('.sync-mark')).toHaveText('Sincronizado', { timeout: 10_000 })
  await tablet.goto('/')
  const tabletRow = tablet.locator('.now-row').filter({ hasText: 'Los asquerosos' })
  await expect(tabletRow.locator('.now-pct')).toContainText('40', { timeout: 10_000 })

  // Desvincular la tableta dejando sus libros.
  await tablet.goto('/ajustes/sincronizar')
  await tablet.getByRole('button', { name: 'Desvincular este dispositivo' }).click()
  await tablet.getByRole('button', { name: 'Desvincular y dejar los libros aquí' }).click()
  await expect(tablet.getByText('Dispositivo desvinculado. Tus libros siguen aquí.')).toBeVisible()
  await expect(tablet.getByRole('button', { name: 'Activar la sincronización' })).toBeVisible()
  expect(await shelfTitles(tablet)).toEqual(['Los asquerosos', 'Nada'])

  // Volver a vincularla con la clave escrita a mano (con espacios en vez de guiones).
  await tablet.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await tablet.getByLabel('Código o clave').fill(key.replace(/-/g, ' '))
  await tablet.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(tablet.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible()
  await expect(tablet.getByTestId('sync-key')).toBeVisible()

  // Borrar los datos del servidor desde el móvil: la tableta se entera al sincronizar.
  await phone.goto('/ajustes/sincronizar')
  await phone.getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
  await phone.locator('.confirm').getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
  await expect(phone.getByText('Datos del servidor borrados. Tus libros siguen en este dispositivo.')).toBeVisible()
  expect(await shelfTitles(phone)).toEqual(['Los asquerosos', 'Nada'])
  await tablet.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await expect(tablet.getByText('Este dispositivo ya no está vinculado.')).toBeVisible()
  await tablet.goto('/')
  await expect(tablet.locator('.sync-mark')).toHaveText('Desvinculado')

  await phoneCtx.close()
  await tabletCtx.close()
})

test('quitado desde otro dispositivo con la pantalla abierta: el primer botón que toca lo muestra desvinculado', async ({ browser, baseURL }) => {
  const address = ip()
  const { context: phoneCtx, page: phone } = await deviceContext(browser, baseURL!, address)
  const { context: tabletCtx, page: tablet } = await deviceContext(browser, baseURL!, address)
  await phone.goto('/ajustes/sincronizar')
  await phone.getByRole('button', { name: 'Activar la sincronización' }).click()
  await phone.getByRole('button', { name: 'Ya la he guardado' }).click()
  await phone.getByRole('button', { name: 'Ahora no' }).click()
  await phone.getByRole('button', { name: 'Mostrar QR' }).click()
  const code = (await phone.getByTestId('link-code').innerText()).trim()
  await tablet.goto('/ajustes/sincronizar')
  await tablet.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await tablet.getByLabel('Código o clave').fill(code)
  await tablet.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(tablet.locator('.sync-status')).toContainText('Sincronizado')

  // El móvil quita la tableta de la lista; la tableta aún no lo sabe.
  await expect(phone.getByText(/✓ .* vinculado\./)).toBeVisible({ timeout: 10_000 })
  await phone.getByRole('button', { name: 'Desvincular', exact: true }).click()
  await phone.locator('.confirm').getByRole('button', { name: 'Desvincular', exact: true }).click()
  await expect(phone.locator('.confirm')).toHaveCount(0)

  await tablet.getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
  await tablet.locator('.confirm').getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
  await expect(tablet.getByText('Se desvinculó desde otro dispositivo')).toBeInViewport()
  await expect(tablet.getByRole('button', { name: 'Activar la sincronización' })).toBeVisible()
  await tablet.screenshot({ path: test.info().outputPath('desvinculado.png') })

  await phoneCtx.close()
  await tabletCtx.close()
})

test('passkey: se añade en un dispositivo y sirve para vincular otro', async ({ browser, baseURL }) => {
  const address = ip()
  const { context: phoneCtx, page: phone } = await deviceContext(browser, baseURL!, address)
  const { context: tabletCtx, page: tablet } = await deviceContext(browser, baseURL!, address)
  // Autenticador virtual de Chromium en cada dispositivo (como el llavero de cada uno).
  const authenticator = async (page: Page) => {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('WebAuthn.enable')
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    })
    return { cdp, authenticatorId }
  }
  const a = await authenticator(phone)
  const b = await authenticator(tablet)

  await addManual(phone, 'Los asquerosos', 'Santiago Lorenzo', 'Pendiente')
  await phone.goto('/ajustes/sincronizar')
  await phone.getByRole('button', { name: 'Activar la sincronización' }).click()
  await phone.getByRole('button', { name: 'Ya la he guardado' }).click()
  await phone.getByRole('button', { name: 'Añadir passkey' }).click()
  await expect(phone.getByText('Passkey añadida.')).toBeVisible()
  await expect(phone.getByText('Passkeys').locator('..')).toContainText('1')

  // El gestor de contraseñas lleva la passkey a la tableta (aquí, a mano entre autenticadores virtuales).
  const { credentials } = await a.cdp.send('WebAuthn.getCredentials', { authenticatorId: a.authenticatorId })
  expect(credentials).toHaveLength(1)
  await b.cdp.send('WebAuthn.addCredential', { authenticatorId: b.authenticatorId, credential: credentials[0]! })

  await tablet.goto('/ajustes/sincronizar')
  await tablet.getByRole('button', { name: 'Vincular este dispositivo' }).click()
  await tablet.getByRole('button', { name: 'Entrar con passkey' }).click()
  await expect(tablet.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible()
  await expect.poll(() => shelfTitles(tablet)).toEqual(['Los asquerosos'])

  // Quitar la passkey desde la tableta (pide confirmación en el sitio, como lo demás).
  await tablet.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(tablet.getByText(/dejará de servir para entrar/)).toBeVisible()
  await tablet.locator('.confirm').getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(tablet.getByText('Passkey quitada.', { exact: false })).toBeVisible()

  await phoneCtx.close()
  await tabletCtx.close()
})

test('un enlace /vincular#código (el QR leído con la cámara del sistema) vincula tras confirmar; sin confirmar, nada', async ({ browser, baseURL, playwright }) => {
  const address = ip()
  // El móvil crea la cuenta y un código por la API (más rápido; el QR ya se prueba arriba).
  const api = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL!, 'CF-Connecting-IP': address } })
  expect((await api.post('/api/account', { data: { device: 'iPhone · Safari' } })).status()).toBe(200)
  const { code } = (await (await api.post('/api/link', { data: {} })).json()) as { code: string }

  const { context, page } = await deviceContext(browser, baseURL!, address)
  // Cualquiera podría mandar un enlace así: primero pregunta (y no ha canjeado nada).
  await page.goto(`/vincular#${code}`)
  await expect(page.getByRole('heading', { name: '¿Vincular este dispositivo?' })).toBeVisible()
  await expect(page.getByText(/Hazlo solo si el QR lo enseña otro dispositivo tuyo/)).toBeVisible()
  await page.waitForTimeout(500)
  expect(await page.evaluate(async () => (await fetch('/api/account')).status)).toBe(401)
  // «Cancelar» lleva a vincular a mano, sin canjear.
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByLabel('Código o clave')).toBeVisible()
  expect(await page.evaluate(async () => (await fetch('/api/account')).status)).toBe(401)
  // Con el enlace otra vez y «Vincular», sí.
  await page.goto(`/vincular#${code}`)
  await page.getByRole('button', { name: 'Vincular', exact: true }).click()
  await expect(page.getByText('Vinculado: tu biblioteca ya está en este dispositivo.')).toBeVisible()
  // El código ya no está en la dirección.
  expect(new URL(page.url()).pathname).toBe('/ajustes/sincronizar')
  expect(new URL(page.url()).hash).toBe('')
  await context.close()
  await api.dispose()
})

test('un enlace /vincular con un código roto o mal codificado no rompe la pantalla: ofrece vincular a mano', async ({ browser, baseURL }) => {
  const { context, page } = await deviceContext(browser, baseURL!, ip())
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const hash of ['%ZZ', 'NOVALE', '']) {
    await page.goto(`/vincular#${hash}`)
    await expect(page.getByLabel('Código o clave'), hash).toBeVisible()
    expect(new URL(page.url()).pathname).toBe('/ajustes/sincronizar')
  }
  expect(errors).toEqual([])
  await context.close()
})
