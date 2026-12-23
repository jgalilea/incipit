/**
 * La app funciona con la política de seguridad (CSP) que sirve el Worker.
 * `vite preview` sirve la build con workerd, que aplica el _headers de los
 * recursos estáticos como en producción: la prueba comprueba que la cabecera
 * llega y que el navegador no bloquea nada.
 */
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { mockOpenLibrary } from './catalog'

// Donde deja la build los recursos estáticos que sube `cf deploy`.
const headers = readFileSync(new URL('../../.cloudflare/output/v1/workers/default/assets/_headers', import.meta.url), 'utf8')
const csp = headers.match(/Content-Security-Policy: (.+)/)![1]!

test('sin violaciones de la CSP en los flujos principales', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  const violations: string[] = []
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text())
  })

  const res = await page.goto('/ajustes')
  expect(res!.headers()['content-security-policy']).toBe(csp)
  // Turnstile (al activar la sincronización): su script y su iframe, y nada más de fuera.
  const directives = Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1)]))
  expect(directives['script-src']!.filter((s) => s.startsWith('https:'))).toEqual(['https://challenges.cloudflare.com'])
  expect(directives['frame-src']).toEqual(['https://challenges.cloudflare.com'])
  // La cámara, solo para la propia app (lector de QR); micrófono y ubicación, para nadie.
  expect(res!.headers()['permissions-policy']).toBe('camera=(self), microphone=(), geolocation=(), interest-cohort=()')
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
