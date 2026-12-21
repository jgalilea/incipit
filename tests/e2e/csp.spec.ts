/**
 * La app funciona con la política de seguridad (CSP) que servirá el Worker.
 * `vite preview` no lee dist/_headers, así que la prueba añade la cabecera a
 * los documentos y comprueba que el navegador no bloquea nada.
 */
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { mockOpenLibrary } from './catalog'

const headers = readFileSync(new URL('../../dist/_headers', import.meta.url), 'utf8')
const csp = headers.match(/Content-Security-Policy: (.+)/)![1]!

test('sin violaciones de la CSP en los flujos principales', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.route(/localhost:\d+\/[^.]*$/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue()
    const res = await route.fetch()
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } })
  })
  const violations: string[] = []
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text())
  })

  await page.goto('/ajustes')
  await page.getByRole('radio', { name: 'Rojo' }).click()
  await page.getByRole('button', { name: 'Oscuro' }).click()
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('link', { name: 'Buscar' }).click()
  await page.getByRole('searchbox').fill('pedro paramo')
  await page.getByRole('button', { name: /Pedro Páramo/ }).click()
  await page.getByRole('button', { name: 'Leyendo', exact: true }).click()
  await page.getByRole('link', { name: 'Biblioteca' }).click()
  await page.getByRole('button', { name: 'Anotar por dónde vas' }).click()
  await page.getByRole('button', { name: /avanzar/ }).click()
  await expect(page.locator('.progress-track')).toHaveAttribute('aria-valuenow', '5')
  // La portada del catálogo se ve (img-src permite Open Library).
  await expect(page.locator('.cover img').first()).toHaveJSProperty('complete', true)
  expect(violations).toEqual([])
})
