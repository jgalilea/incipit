/**
 * Accesibilidad automática (axe, WCAG 2.2 A y AA) de las pantallas
 * principales, en claro y en oscuro, con el acento por defecto y con el
 * amarillo (el más delicado para el contraste).
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))

async function check(page: Page, where: string) {
  // Los fundidos (portadas, edición en Buscar) se miden al terminar, no a medias.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  // Sin zoom: lo pidió el usuario para que parezca una app nativa (decisiones.md). Es lo único que se excluye.
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['meta-viewport'])
    .analyze()
  const problems = r.violations.map((v) => `${where}: ${v.id} (${v.impact}) ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)
  expect(problems).toEqual([])
}

for (const scheme of ['light', 'dark'] as const) {
  for (const accent of ['blue', 'yellow'] as const) {
    test(`pantallas principales en ${scheme} con acento ${accent}`, async ({ page }) => {
      await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      await mockOpenLibrary(page)
      await page.goto('/importar')
      await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
      await check(page, 'importar (plan)')
      await page.getByRole('button', { name: /Importar/ }).click()
      await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })

      await page.goto('/ajustes')
      await page.getByRole('radio', { name: accent === 'blue' ? 'Azul' : 'Amarillo' }).click()
      await check(page, 'ajustes')

      await page.goto('/')
      await expect(page.locator('.now-row')).toBeVisible()
      await check(page, 'biblioteca')
      await page.getByRole('button', { name: /Anotar|Actualizar/ }).click()
      await check(page, 'biblioteca con el editor de progreso')

      await page.goto('/estante/leidos')
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await check(page, 'estante')
      await page.getByRole('link', { name: /La sombra del viento/ }).click()
      await expect(page.getByText(/novela del escritor español Carlos Ruiz Zafón/)).toBeVisible()
      await page.locator('.reading-row').first().click()
      await check(page, 'ficha')

      await page.goto('/buscar')
      await page.getByRole('searchbox').fill('pedro paramo')
      await page.getByRole('button', { name: /Pedro Páramo/ }).click()
      await check(page, 'buscar')

      await page.goto('/revisar')
      await expect(page.getByRole('heading', { level: 1, name: 'Revisar' })).toBeVisible()
      await check(page, 'revisar')
      await page.goto('/resumen')
      await expect(page.getByRole('heading', { level: 1, name: 'Resumen' })).toBeVisible()
      await check(page, 'resumen')

      // Fase 3: sincronizar dispositivos y privacidad.
      await page.goto('/privacidad')
      await expect(page.getByRole('heading', { level: 1, name: 'Privacidad' })).toBeVisible()
      await check(page, 'privacidad')
      await page.goto('/ajustes/sincronizar')
      await check(page, 'sincronizar (sin activar)')
      await page.getByRole('button', { name: 'Vincular este dispositivo' }).click()
      await check(page, 'vincular')
      await page.getByRole('button', { name: '← Sincronizar' }).click()
      await page.getByRole('button', { name: 'Activar la sincronización' }).click()
      await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
      await check(page, 'clave')
      await page.getByRole('button', { name: 'Ya la he guardado' }).click()
      await check(page, 'oferta de passkey')
      await page.getByRole('button', { name: 'Ahora no' }).click()
      await page.getByRole('button', { name: 'Mostrar QR' }).click()
      await expect(page.getByTestId('link-code')).toBeVisible()
      await page.getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
      await check(page, 'sincronizar (activada, con QR y confirmación de borrar)')
      await page.goto('/')
      await expect(page.locator('.sync-mark')).toBeVisible()
      await check(page, 'biblioteca con la marca de sincronización')
    })
  }
}

test.describe('escritorio', () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false })
  test('biblioteca, ficha y ficha previa de búsqueda', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
    await mockOpenLibrary(page)
    await page.goto('/importar')
    await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
    await page.getByRole('button', { name: /Importar/ }).click()
    await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })
    await page.goto('/')
    await expect(page.locator('.now-row')).toBeVisible()
    await check(page, 'biblioteca (escritorio)')
    await page.goto('/estante/leidos')
    await page.getByRole('link', { name: /La sombra del viento/ }).click()
    await expect(page.getByText(/novela del escritor español Carlos Ruiz Zafón/)).toBeVisible()
    await check(page, 'ficha (escritorio)')
    await page.goto('/buscar')
    await page.getByRole('searchbox').fill('nada laforet')
    await page.getByRole('button', { name: /^Nada/ }).click()
    await expect(page.locator('.hit-preview')).toContainText('Destino, 2020')
    await check(page, 'buscar con ficha previa (escritorio)')
  })
})
