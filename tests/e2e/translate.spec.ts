/**
 * Traducir la sinopsis (fase 4). El servidor, en local, responde un texto simulado; el traductor del
 * navegador se quita o se sustituye. Con CAPTURAS=/carpeta, además se capturan las pantallas.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.CAPTURAS
const ENGLISH = 'Ryland Grace is the sole survivor on a desperate mission, and if he fails, humanity and the earth itself will perish.\n\nExcept that right now, he does not know that.'

async function setup(page: Page, opts: { translator?: 'fake' } = {}) {
  await mockOpenLibrary(page)
  // Una sinopsis en inglés.
  await page.route('https://openlibrary.org/works/OL4W.json', (route) =>
    route.fulfill({
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': '*' },
      body: JSON.stringify({ key: '/works/OL4W', title: 'Project Hail Mary', authors: [{ author: { key: '/authors/OL4A' } }], description: ENGLISH }),
    }),
  )
  await page.addInitScript((fake) => {
    const w = window as unknown as { Translator?: unknown }
    delete w.Translator
    if (fake)
      w.Translator = {
        availability: async () => 'available',
        create: async () => ({ translate: async (s: string) => `Del navegador: ${s.slice(0, 12)}`, destroy: () => undefined }),
      }
  }, opts.translator === 'fake')
  const asked: string[] = []
  page.on('request', (r) => r.url().endsWith('/api/translate') && asked.push(r.postData() ?? ''))
  return asked
}

async function preview(page: Page) {
  await page.goto('/buscar')
  await page.getByRole('searchbox').fill('project hail mary')
  await page.getByRole('button', { name: /Hail Mary/ }).click()
  await expect(page.locator('.hit-preview-synopsis')).toContainText('sole survivor')
}

async function check(page: Page, where: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).disableRules(['meta-viewport']).analyze()
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
}

for (const scheme of ['light', 'dark'] as const) {
  test(`traducir con el servidor, ver el original y que quede guardada (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    const asked = await setup(page)
    await preview(page)
    const box = page.locator('.hit-preview-synopsis')
    await expect(box.locator('[lang="en"]')).toBeVisible()
    await box.getByRole('button', { name: 'Traducir al español' }).click()
    await expect(box.locator('[lang="es"]')).toContainText('Traducción simulada')
    await expect(box).toContainText('Traducción automática · Fuente: Open Library')
    expect(asked).toEqual(['{"workId":"OL4W"}'])
    await check(page, 'ficha previa traducida')
    if (DIR) {
      await box.scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${DIR}/2-traducida-${scheme}.png` })
    }
    await box.getByRole('button', { name: 'Ver el original' }).click()
    await expect(box.locator('[lang="en"]')).toContainText('sole survivor')
    await box.getByRole('button', { name: 'Traducir al español' }).click()
    await expect(box.locator('[lang="es"]')).toBeVisible()

    // En la ficha del libro, ya guardada: sin volver a pedirla.
    await page.getByRole('button', { name: 'Pendiente', exact: true }).click()
    await page.getByRole('button', { name: 'Abrir ficha' }).click()
    await page.getByRole('button', { name: 'Traducir al español' }).click()
    await expect(page.locator('.screen [lang="es"]')).toContainText('Traducción simulada')
    expect(asked).toHaveLength(1)
    await check(page, 'ficha traducida')
    if (DIR) await page.screenshot({ path: `${DIR}/3-ficha-traducida-${scheme}.png`, fullPage: true })
  })
}

test('con traductor en el navegador, no se pide nada al servidor', async ({ page }) => {
  const asked = await setup(page, { translator: 'fake' })
  await preview(page)
  await page.getByRole('button', { name: 'Traducir al español' }).click()
  await expect(page.locator('.hit-preview-synopsis [lang="es"]')).toContainText('Del navegador: Ryland Grace')
  expect(asked).toEqual([])
})

test('los fallos se dicen, el original sigue y se puede reintentar; en español no hay botón', async ({ page }) => {
  await setup(page)
  let answer: { status: number; error: string } | null = { status: 429, error: 'aiLimit' }
  await page.route('**/api/translate', (route) =>
    answer ? route.fulfill({ status: answer.status, contentType: 'application/json', body: JSON.stringify({ error: answer.error }) }) : route.fallback(),
  )
  await preview(page)
  const box = page.locator('.hit-preview-synopsis')
  await box.getByRole('button', { name: 'Traducir al español' }).click()
  await expect(box).toContainText('Se ha alcanzado el límite de traducciones de hoy. Vuelve a probar mañana.')
  await expect(box.locator('[lang="en"]')).toContainText('sole survivor')
  await check(page, 'traducción sin cupo')
  if (DIR) {
    await box.scrollIntoViewIfNeeded()
    await page.screenshot({ path: `${DIR}/4-sin-cupo-light.png` })
  }
  answer = { status: 429, error: 'tooMany' }
  await box.getByRole('button', { name: 'Reintentar' }).click()
  await expect(box).toContainText('Demasiadas traducciones seguidas. Prueba en un minuto.')
  answer = null
  await box.getByRole('button', { name: 'Reintentar' }).click()
  await expect(box.locator('[lang="es"]')).toBeVisible()

  await page.getByRole('searchbox').fill('nada laforet')
  await page.getByRole('button', { name: /^Nada/ }).click()
  await expect(page.locator('.hit-preview-synopsis .prose')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Traducir al español' })).toHaveCount(0)
  await page.goto('/privacidad')
  await expect(page.getByText('Traducir una sinopsis:')).toBeVisible()
  await check(page, 'privacidad')
  if (DIR) await page.screenshot({ path: `${DIR}/5-privacidad-light.png`, fullPage: true })
  if (DIR) {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.screenshot({ path: `${DIR}/5-privacidad-dark.png`, fullPage: true })
  }
})
