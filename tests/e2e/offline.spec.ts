import { expect, test } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

test.use({ serviceWorkers: 'allow' })

test('sin conexión: la app abre y funciona entera con el service worker', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/nuevo')
  await page.getByLabel('Título').fill('Los asquerosos')
  await page.getByRole('button', { name: 'Leyendo' }).click()
  await page.getByRole('button', { name: 'Añadir' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Los asquerosos' })).toBeVisible()

  // Espera a que el service worker controle la página y termine la precarga.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await context.setOffline(true)
  await page.goto('/')
  await expect(page.locator('.now-row')).toContainText('Los asquerosos')
  // Pantallas cargadas bajo demanda también van sin red.
  await page.getByRole('link', { name: 'Resumen' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Resumen' })).toBeVisible()
  await page.goto('/ajustes')
  await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible()
  // Buscar avisa de que necesita conexión.
  await page.getByRole('link', { name: 'Buscar' }).click()
  await page.getByRole('searchbox').fill('dune')
  await expect(page.getByText(/Sin conexión: buscar libros nuevos necesita internet/)).toBeVisible()
})

test('las portadas se descargan por adelantado y se ven sin conexión', async ({ page, context }) => {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/buscar')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
  for (const [q, title] of [
    ['dune herbert', /^Dune/],
    ['nada laforet', /^Nada/],
  ] as const) {
    await page.getByRole('searchbox').fill(q)
    await page.getByRole('button', { name: title }).click()
    await expect(page.locator('.hit-preview .book-data')).not.toContainText('Buscando…')
    await page.locator('.hit-preview').getByRole('button', { name: 'Pendiente', exact: true }).click()
  }
  // Sin abrir la Biblioteca: las portadas de los libros nuevos se guardan solas.
  await expect
    .poll(
      () => page.evaluate(async () => (await (await caches.open('incipit-covers-v2')).keys()).map((r) => r.url.split('/').pop()).sort()),
      {
        timeout: 15_000,
      },
    )
    .toEqual(['2001-M.jpg', '5001-M.jpg'])
  // Guardadas con su tamaño real, no como respuestas opacas.
  expect(
    await page.evaluate(
      async () => (await (await caches.open('incipit-covers-v2')).match('https://covers.openlibrary.org/b/id/2001-M.jpg'))?.type,
    ),
  ).not.toBe('opaque')

  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await context.setOffline(true)
  await page.goto('/estante/pendientes')
  // Las dos imágenes cargadas de la caché (si fallaran, la portada pasaría a la tipográfica y no habría <img>).
  await expect(page.locator('.cover img:is(.instant, .fade)')).toHaveCount(2)
  expect(await page.locator('.cover img').evaluateAll((is) => is.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true)
})
