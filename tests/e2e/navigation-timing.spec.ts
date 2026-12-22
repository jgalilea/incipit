/**
 * Tiempo de cambio de pantalla: desde el toque hasta que el contenido nuevo
 * está pintado, y si en medio se ve una pantalla en blanco. Solo informa
 * (TIEMPOS=1 npx playwright test navigation-timing).
 */
import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))
test.skip(!process.env.TIEMPOS, 'TIEMPOS=1 para medir')

async function timed(page: Page, label: string, act: () => Promise<void>, ready: () => Promise<void>) {
  await page.evaluate(() => {
    const w = window as unknown as { blank: number; obs?: MutationObserver }
    w.obs?.disconnect()
    w.blank = 0
    const obs = new MutationObserver(() => {
      const m = document.querySelector('#main main')
      if (m && m.children.length === 0) w.blank++
    })
    obs.observe(document.getElementById('main')!, { childList: true, subtree: true })
    w.obs = obs
  })
  const t0 = Date.now()
  await act()
  await ready()
  const ms = Date.now() - t0
  const blank = await page.evaluate(() => (window as unknown as { blank: number }).blank)
  console.log(`${label.padEnd(34)} ${String(ms).padStart(5)} ms  ${blank ? `(${blank} pantallas en blanco)` : ''}`)
}

test('tiempos de navegación', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15000 })
  await page.goto('/')
  await expect(page.locator('.now-row')).toBeVisible()
  // Lo que tarda la app en quedarse quieta tras abrirla (ahí precarga el resto).
  await page.waitForTimeout(2500)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  for (let round = 1; round <= 2; round++) {
    await timed(
      page,
      `${round}ª Biblioteca → Leídos`,
      () => page.getByRole('link', { name: /Leídos/ }).click(),
      () => page.locator('.book-item').first().waitFor(),
    )
    await timed(
      page,
      `${round}ª Leídos → Ficha`,
      () => page.locator('.book-item').first().click(),
      () => page.locator('.book-title').waitFor(),
    )
    await timed(
      page,
      `${round}ª Ficha → Buscar`,
      () => page.getByRole('link', { name: 'Buscar' }).click(),
      () => page.getByRole('searchbox').waitFor(),
    )
    await timed(
      page,
      `${round}ª Buscar → Resumen`,
      () => page.getByRole('link', { name: 'Resumen' }).click(),
      () => page.locator('.summary-hero').waitFor(),
    )
    await timed(
      page,
      `${round}ª Resumen → Biblioteca`,
      () => page.getByRole('link', { name: 'Biblioteca' }).click(),
      () => page.locator('.now-row').first().waitFor(),
    )
  }
})
