/**
 * Capturas de las pantallas principales, en claro y en oscuro, para revisarlas
 * a ojo. Solo se ejecuta si se indica la carpeta: CAPTURAS=/ruta npx playwright test screenshots
 */
import { expect, test, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.CAPTURAS
const CSV = fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url))

test.skip(!DIR, 'Define CAPTURAS=/carpeta para generar las capturas')

async function populate(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
  await mockOpenLibrary(page)
  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(CSV)
  await page.getByRole('checkbox', { name: /One Piece/ }).check()
  await page.getByRole('button', { name: /Importar/ }).click()
  await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 15_000 })
  await page.screenshot({ path: `${DIR}/importar.png`, fullPage: true })
  await page.getByRole('button', { name: /Revisar/ }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Revisar' })).toBeVisible()
  await page.screenshot({ path: `${DIR}/revisar.png`, fullPage: true })
  // Un libro leyendo con progreso, otro sin él.
  await page.goto('/buscar?q=dune')
  await page.goto('/')
}

for (const [device, viewport] of [
  ['movil', null],
  ['escritorio', { width: 1440, height: 900 }],
] as const) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`capturas en ${device}, ${scheme === 'light' ? 'claro' : 'oscuro'}`, async ({ browser }) => {
      const context = await browser.newContext(
        viewport
          ? { viewport, locale: 'es-ES', timezoneId: 'Europe/Madrid', serviceWorkers: 'block' }
          : {
              ...(await import('@playwright/test')).devices['Pixel 7'],
              locale: 'es-ES',
              timezoneId: 'Europe/Madrid',
              serviceWorkers: 'block',
            },
      )
      const page = await context.newPage()
      await page.emulateMedia({ colorScheme: scheme })
      await populate(page)
      const s = (name: string) => page.screenshot({ path: `${DIR}/${device}-${name}-${scheme}.png`, fullPage: !viewport })

      await page
        .locator('.now-row')
        .first()
        .getByRole('button', { name: /Anotar|Actualizar/ })
        .click()
      await page.getByRole('spinbutton').fill('62')
      await page.waitForTimeout(600)
      await s('biblioteca-editor')
      await page.getByRole('button', { name: 'Listo' }).click()
      await page.waitForTimeout(300)
      await s('biblioteca')

      await page.getByRole('link', { name: /Leídos/ }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Leídos' })).toBeVisible()
      await s('estante')
      await page.getByRole('link', { name: /La sombra del viento/ }).click()
      await expect(page.getByText(/novela del escritor español Carlos Ruiz Zafón/)).toBeVisible()
      // Que termine la transición de la portada antes de capturar.
      await page.waitForTimeout(500)
      await s('ficha')

      await page.getByRole('link', { name: 'Buscar' }).click()
      await page.getByRole('searchbox').fill('nada laforet')
      await page.getByRole('button', { name: /^Nada/ }).click()
      await expect(page.getByText('Destino, 2020')).toBeVisible()
      await s('buscar')

      await page.goto('/ajustes')
      await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible()
      await s('ajustes')
      await page.getByRole('link', { name: 'Resumen' }).click()
      await expect(page.getByRole('heading', { level: 1, name: 'Resumen' })).toBeVisible()
      await s('resumen')

      // Fase 3: sincronizar dispositivos.
      await page.goto('/ajustes/sincronizar')
      await expect(page.getByRole('heading', { level: 1, name: 'Sincronizar' })).toBeVisible()
      await s('sync-1-sin-activar')
      await page.getByRole('button', { name: 'Vincular este dispositivo' }).click()
      await s('sync-2-vincular')
      await page.getByRole('button', { name: '← Sincronizar' }).click()
      await page.getByRole('button', { name: 'Activar la sincronización' }).click()
      await expect(page.getByRole('heading', { name: 'Tu clave' })).toBeVisible({ timeout: 15_000 })
      await s('sync-3-clave')
      await page.getByRole('button', { name: 'Ya la he guardado' }).click()
      await s('sync-4-passkey')
      await page.getByRole('button', { name: 'Ahora no' }).click()
      await page.getByRole('button', { name: 'Mostrar QR' }).click()
      await expect(page.getByTestId('link-code')).toBeVisible()
      await s('sync-5-panel-qr')
      // En escritorio, el enlace a la privacidad se colaba a la derecha del botón de borrar (captura del usuario, 23-12-2026).
      const del = (await page.getByRole('button', { name: 'Borrar mis datos del servidor' }).boundingBox())!
      const privacy = (await page.getByRole('button', { name: 'Política de privacidad →' }).boundingBox())!
      expect(privacy.y, 'el enlace de privacidad va debajo del botón').toBeGreaterThanOrEqual(del.y + del.height)
      await page.getByRole('button', { name: 'Desvincular este dispositivo' }).scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${DIR}/${device}-sync-5b-panel-final-${scheme}.png` })
      await page.getByRole('button', { name: 'Ver', exact: true }).click()
      await page.getByRole('button', { name: 'Desvincular este dispositivo' }).click()
      await page.getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
      await s('sync-6-panel-confirmaciones')
      await page.goto('/')
      await expect(page.locator('.sync-mark')).toBeVisible()
      await s('sync-7-biblioteca-marca')
      await page.goto('/ajustes')
      await expect(page.getByRole('heading', { level: 1, name: 'Ajustes' })).toBeVisible()
      await s('sync-8-ajustes')
      await page.getByRole('button', { name: 'Borrar los datos de este dispositivo' }).click()
      await page.locator('.confirm').scrollIntoViewIfNeeded()
      await page.screenshot({ path: `${DIR}/${device}-sync-8b-borrar-${scheme}.png` })
      await page.getByRole('button', { name: 'Cancelar' }).click()
      await page.goto('/privacidad')
      await expect(page.getByRole('heading', { level: 1, name: 'Privacidad' })).toBeVisible()
      await s('sync-9-privacidad')
      await context.close()
    })
  }
}
