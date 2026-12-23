/**
 * La portada vuela de la lista a la ficha y de vuelta (transiciones de vista).
 * Se espía document.startViewTransition para ver qué elemento lleva el nombre
 * de la transición antes y después del cambio de pantalla.
 */
import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))

async function setup(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await page.addInitScript(() => {
    const w = window as unknown as { vt: { before: string[]; after: string[] }[] }
    w.vt = []
    const named = () =>
      [...document.querySelectorAll<HTMLElement>('[data-cover-book]')]
        .filter((e) => e.style.viewTransitionName === 'book-cover')
        .map((e) => e.className.replace('cover ', '').trim())
    const orig = document.startViewTransition?.bind(document)
    if (!orig) return
    document.startViewTransition = ((cb: () => void) => {
      const before = named()
      return orig(() => {
        cb()
        w.vt.push({ before, after: named() })
      })
    }) as typeof document.startViewTransition
  })
  await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })
  await page.goto('/')
}

const transitions = (page: Page) => page.evaluate(() => (window as unknown as { vt: unknown[] }).vt)

test('la portada vuela de la lista a la ficha y vuelve al ir atrás', async ({ page }) => {
  await setup(page)
  // Desde los leídos del año.
  await page.locator('.cover-grid').getByRole('link', { name: 'La sombra del viento' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'La sombra del viento' })).toBeVisible()
  // Atrás: regresa a su sitio en la lista.
  await page.getByRole('button', { name: '← Biblioteca' }).click()
  await expect(page.locator('.now-row')).toBeVisible()
  await expect
    .poll(() => transitions(page))
    .toEqual([
      { before: [''], after: ['book-cover'] },
      { before: ['book-cover'], after: [''] },
    ])
  // Desde el título de «Leyendo ahora»: vuela la portada de esa fila.
  await page.locator('.now-row h3 a').first().click()
  await expect.poll(async () => ((await transitions(page)) as unknown[]).at(-1)).toEqual({ before: ['now-cover'], after: ['book-cover'] })
})

test('con «reducir movimiento» no hay transición', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await setup(page)
  await page.locator('.cover-grid').getByRole('link', { name: 'La sombra del viento' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'La sombra del viento' })).toBeVisible()
  expect(await transitions(page)).toEqual([])
})
