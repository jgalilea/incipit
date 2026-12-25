/**
 * Explorar por temática (fase 4): en Buscar, sin nada escrito. Con CAPTURAS=/carpeta, además se
 * capturan las pantallas.
 */
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockOpenLibrary } from './catalog'

const DIR = process.env.CAPTURAS

async function check(page: Page, where: string) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => undefined))))
  const r = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .disableRules(['meta-viewport'])
    .analyze()
  expect(r.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([])
}

const themes = (page: Page) => page.getByRole('group', { name: 'Explorar por temática' })
const hits = (page: Page) => page.locator('.hits > li')

for (const scheme of ['light', 'dark'] as const) {
  test(`explorar un tema, ver más sin repetidos, ir a un libro y volver (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
    const log = await mockOpenLibrary(page)
    const searches = () => log.urls.filter((u) => u.startsWith('/search.json') && u.includes('subject'))
    const wikidata = () => log.urls.filter((u) => u.startsWith('wikidata'))
    await page.goto('/buscar')
    await themes(page).getByRole('button', { name: 'Fantasía' }).click()
    await expect(page).toHaveURL(/\/buscar\?tema=fantasy$/)
    await expect(page.getByRole('heading', { name: 'Fantasía: los más leídos, en español' })).toBeVisible()
    await expect(hits(page)).toHaveCount(20)
    await expect(hits(page).first()).toContainText('El archivo de las tormentas')
    // Las sagas, como en cualquier lista: dos consultas.
    await expect.poll(() => wikidata().length).toBe(2)

    // Una sola petición: en la primera página ya hay bastantes.
    expect(searches()).toHaveLength(1)

    await page.getByRole('button', { name: 'Ver más' }).click()
    // La segunda página repite uno de la primera: no sale dos veces.
    await expect(hits(page)).toHaveCount(39)
    await expect.poll(() => wikidata().length).toBe(4)
    // De los ya preguntados, nada.
    expect(wikidata().slice(2).join()).not.toContain('OL6W')
    await check(page, 'explorar')
    if (DIR) {
      // Arriba, las temáticas y los primeros resultados.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `${DIR}/7-explorar-${scheme}.png` })
    }
    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(hits(page)).toHaveCount(59)
    // Las sagas de las tres páginas ya preguntadas (dos consultas por página).
    await expect.poll(() => wikidata().length).toBe(6)
    // En la última quedan pocos y no hay más: se dice.
    await page.getByRole('button', { name: 'Ver más' }).click()
    await expect(hits(page)).toHaveCount(65)
    await expect(page.getByRole('button', { name: 'Ver más' })).toHaveCount(0)
    await expect(page.getByText('No hay más de este tema.')).toBeVisible()
    expect(searches().map((u) => new URL(u, 'http://x').searchParams.get('offset'))).toEqual(['0', '40', '80', '120'])
    await expect.poll(() => wikidata().length).toBe(8)

    // Ficha previa, añadir, abrir la ficha y volver: siguen las tres páginas sin pedir nada.
    await hits(page).first().getByRole('button', { name: /El camino de los reyes/ }).click()
    await page.getByRole('button', { name: 'Pendiente', exact: true }).click()
    const asked = searches().length
    await page.getByRole('button', { name: 'Abrir ficha' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'El camino de los reyes' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/tema=fantasy$/)
    await expect(hits(page)).toHaveCount(65)
    await expect(themes(page).getByRole('button', { name: 'Fantasía' })).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(1500)
    expect(searches()).toHaveLength(asked)
    // Ni una consulta más a Wikidata al volver.
    expect(wikidata().filter((u) => u.includes('VALUES ?olid'))).toHaveLength(4)

    // Al escribir se deja el tema; al borrar, vuelven las temáticas sin ninguna marcada.
    await page.getByRole('searchbox').fill('pedro paramo')
    await expect(themes(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Pedro Páramo/ })).toBeVisible()
    await expect(page).toHaveURL(/q=pedro/)
    await page.getByRole('searchbox').fill('')
    await expect(themes(page).getByRole('button', { pressed: true })).toHaveCount(0)

    // Otra temática sin resultados, y tocarla otra vez la quita.
    await themes(page).getByRole('button', { name: 'Poesía y teatro' }).click()
    await expect(page.getByText('No hay en Open Library libros en español que podamos dar por buenos para este tema.')).toBeVisible()
    await themes(page).getByRole('button', { name: 'Poesía y teatro' }).click()
    await expect(page).toHaveURL(/\/buscar$/)
    await expect(hits(page)).toHaveCount(0)
  })
}

test('con pocos buenos, pide hasta tres páginas por toque y sigue ofreciendo más', async ({ page }) => {
  const log = await mockOpenLibrary(page)
  const searches = () => log.urls.filter((u) => u.startsWith('/search.json') && u.includes('subject'))
  await page.goto('/buscar')
  await themes(page).getByRole('button', { name: 'Aventuras' }).click()
  await expect(hits(page)).toHaveCount(3)
  expect(searches()).toHaveLength(3)
  await page.getByRole('button', { name: 'Ver más' }).click()
  // La cuarta es la última: nada nuevo.
  await expect(page.getByText('No hay más de este tema.')).toBeVisible()
  expect(searches()).toHaveLength(4)
})

test('cambiar de tema cancela el anterior; un fallo se dice y se puede reintentar', async ({ page }) => {
  await mockOpenLibrary(page)
  let fail = true
  let release: () => void = () => undefined
  const held = new Promise<void>((r) => (release = r))
  await page.route(/openlibrary\.org\/search\.json.*horror/, async (route) => {
    await held
    await route.fallback().catch(() => undefined)
  })
  await page.route(/openlibrary\.org\/search\.json.*humor/, (route) =>
    fail ? route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' }) : route.fallback(),
  )
  await page.goto('/buscar')
  await themes(page).getByRole('button', { name: 'Terror' }).click()
  await themes(page).getByRole('button', { name: 'Fantasía' }).click()
  release()
  await expect(hits(page)).toHaveCount(20)
  await expect(page.getByRole('heading', { name: 'Fantasía: los más leídos, en español' })).toBeVisible()

  await themes(page).getByRole('button', { name: 'Humor' }).click()
  await expect(page.getByText('Open Library no responde.')).toBeVisible({ timeout: 20_000 })
  fail = false
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(hits(page)).toHaveCount(20)

  // Y si falla «Ver más», los que ya había siguen.
  fail = true
  await page.getByRole('button', { name: 'Ver más' }).click()
  await expect(page.getByText('No se han podido cargar más.')).toBeVisible({ timeout: 20_000 })
  await expect(hits(page)).toHaveCount(20)
  fail = false
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(hits(page)).toHaveCount(39)
})
