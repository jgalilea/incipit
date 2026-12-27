/**
 * Recordatorio de copia de seguridad (boceto I): cuándo sale, qué hacen sus tres botones y que no sale
 * sincronizando. Accesibilidad en claro y oscuro con el acento amarillo.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { syntheticBackup } from './biblioteca'

const SHOTS = process.env.CAPTURAS

const day = (date: string) => new Date(`${date}T10:00:00+01:00`)

/** Una biblioteca de `n` libros importada el 21-12-2026 y la Biblioteca abierta una vez. */
async function library(page: Page, n: number) {
  await page.clock.setFixedTime(day('2026-12-21'))
  await page.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
  await page.goto('/ajustes')
  // Con la copia ya en el dispositivo vacío contaría como copia: aquí los libros llegan como de Goodreads.
  const data = { ...syntheticBackup(n), exportedAt: undefined }
  await page.getByLabel(/Importar copia/).setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await expect(page.getByRole('status').filter({ hasText: 'Copia importada' })).toBeVisible()
  await page.goto('/')
  await expect(page.locator('.shelves')).toBeVisible()
  await page.waitForLoadState('load')
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const req = indexedDB.open('incipit')
        const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
        const row = await new Promise((r) => {
          const q = db.transaction('meta').objectStore('meta').get('backupSince')
          q.onsuccess = () => r(q.result)
        })
        db.close()
        return !!row
      }),
    )
    .toBe(true)
}

const notice = (page: Page) => page.getByRole('region', { name: 'Copia de seguridad' })

async function reopen(page: Page, date: string) {
  await page.clock.setFixedTime(day(date))
  await page.goto('/')
  await expect(page.locator('.shelves')).toBeVisible()
}

/** El aviso se carga aparte: para decir que no está, se espera a que haya tenido ocasión de salir. */
async function expectNoNotice(page: Page) {
  await page.waitForTimeout(500)
  await expect(notice(page)).toHaveCount(0)
}

test('sale a los 30 días, «Ahora no» lo calla y tras una copia solo vuelve si hay cambios', async ({ page }) => {
  await library(page, 12)
  await expectNoNotice(page)
  await reopen(page, '2027-01-19')
  await expectNoNotice(page)

  await reopen(page, '2027-01-21')
  await expect(notice(page)).toContainText('Tus 12 libros solo están en este dispositivo. Todavía no has guardado ninguna copia.')
  for (const button of await notice(page).getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44)

  // Ir a sincronizar y volver sin activarla: sigue.
  await notice(page).getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Sincronizar' })).toBeVisible()
  await page.goBack()
  await expect(notice(page)).toBeVisible()

  const shelves = (await page.locator('.shelves').boundingBox())!.y
  await notice(page).getByRole('button', { name: 'Ahora no' }).click()
  await expect(notice(page).getByText('De acuerdo. Te lo recordaré dentro de 30 días.')).toBeFocused()
  expect((await page.locator('.shelves').boundingBox())!.y).toBe(shelves)
  await reopen(page, '2027-02-19')
  await expectNoNotice(page)
  await reopen(page, '2027-02-21')
  await expect(notice(page)).toBeVisible()

  // La copia desde Ajustes también cuenta; el CSV, no.
  await page.goto('/ajustes')
  const [csv] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /hoja de cálculo/i }).click()])
  expect(csv.suggestedFilename()).toMatch(/\.csv$/)
  await expect(page.getByText('Todavía no has guardado ninguna copia en este dispositivo.')).toBeVisible()
  const [json] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Exportar copia/ }).click()])
  expect(json.suggestedFilename()).toBe('incipit-2027-02-21.json')
  await expect(page.getByText('Última copia en este dispositivo: hoy.')).toBeVisible()

  // Sin cambios no vuelve; con uno, sí.
  await reopen(page, '2027-04-10')
  await expectNoNotice(page)
  await page.locator('.now-row').first().getByRole('button', { name: /Anotar|Actualizar/ }).click()
  await page.locator('.now-row').first().getByRole('button', { name: /avanzar/ }).click()
  await page.locator('.now-row').first().getByRole('button', { name: 'Listo' }).click()
  await expect(notice(page)).toContainText('Última copia: hace 48 días.')
})

test('con menos de 10 libros no sale; sincronizando, tampoco', async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ 'CF-Connecting-IP': `198.18.0.${Math.floor(Math.random() * 250) + 1}` })
  await library(page, 9)
  await reopen(page, '2027-03-01')
  await expectNoNotice(page)

  await library(page, 12)
  await reopen(page, '2027-03-01')
  await expect(notice(page)).toBeVisible()
  await page.goto('/ajustes/sincronizar')
  await page.getByRole('button', { name: 'Activar la sincronización' }).click()
  await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
  await reopen(page, '2027-03-01')
  await expectNoNotice(page)
})

for (const scheme of ['light', 'dark'] as const) {
  test(`accesible en ${scheme} con el acento amarillo, en móvil y escritorio`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    await library(page, 12)
    await page.goto('/ajustes')
    await page.getByRole('radio', { name: 'Amarillo' }).click()
    await reopen(page, '2027-01-21')
    await expect(notice(page)).toBeVisible()
    const axe = async (where: string) => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).disableRules(['meta-viewport']).analyze()
      expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
    }
    const shot = async (name: string) => {
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` })
    }
    await axe('aviso')
    await shot('aviso-movil')
    await page.setViewportSize({ width: 1280, height: 800 })
    await shot('aviso-escritorio')
    await notice(page).getByRole('button', { name: 'Ahora no' }).click()
    await axe('confirmación')
    await shot('confirmacion-escritorio')
    await page.goto('/ajustes')
    await expect(page.getByText('Todavía no has guardado ninguna copia en este dispositivo.')).toBeVisible()
    await page.getByText('Todavía no has guardado').scrollIntoViewIfNeeded()
    await axe('ajustes')
    await shot('ajustes-escritorio')
    await page.setViewportSize({ width: 412, height: 839 })
    await page.getByText('Todavía no has guardado').scrollIntoViewIfNeeded()
    await shot('ajustes-movil')
  })
}
