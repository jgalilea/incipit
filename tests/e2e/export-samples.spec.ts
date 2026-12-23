/**
 * Imágenes de muestra del resumen, con portadas reales de Open Library (las de
 * los bocetos), para revisar la calidad a 2160 px. Necesita red. Solo con
 * MUESTRAS=/carpeta npx playwright test export-samples
 */
import { expect, test } from '@playwright/test'
import { writeFileSync } from 'node:fs'

const DIR = process.env.MUESTRAS
test.skip(!DIR, 'MUESTRAS=/carpeta para generar las imágenes')
test.setTimeout(900_000)

// Libros de bocetos/comun/datos.js (ediciones en español de Open Library).
const BOOKS: [string, string, number | null, number, number, string, string][] = [
  ['La sombra del viento', 'Carlos Ruiz Zafón', 15156378, 576, 9, '2026-01-02', '2026-01-14'],
  ['Pedro Páramo', 'Juan Rulfo', 1053895, 130, 10, '2026-01-16', '2026-01-17'],
  ['Proyecto Hail Mary', 'Andy Weir', 11482074, 496, 9, '2026-01-20', '2026-02-11'],
  ['Patria', 'Fernando Aramburu', 8179747, 647, 8, '2026-02-15', '2026-03-26'],
  ['Nada', 'Carmen Laforet', 3332414, 295, 9, '2026-03-30', '2026-04-16'],
  ['Los pilares de la Tierra', 'Ken Follett', 10724359, 1040, 7, '2026-04-20', '2026-05-31'],
  ['La vegetariana', 'Han Kang', 8027440, 192, 6, '2026-06-10', '2026-06-21'],
  ['Ficciones', 'Jorge Luis Borges', 14553265, 196, 10, '2026-07-03', '2026-07-25'],
  ['El hobbit', 'J. R. R. Tolkien', 15146094, 310, 8, '2026-08-01', '2026-08-14'],
  ['La casa de los espíritus', 'Isabel Allende', 15215112, 453, 8, '2026-09-07', '2026-10-12'],
  ['Los renglones torcidos de Dios', 'Torcuato Luca de Tena', 9626573, 407, 9, '2026-10-20', '2026-11-15'],
  ['Los asquerosos', 'Santiago Lorenzo', null, 176, 7, '2026-11-28', '2026-12-06'],
  ['El infinito en un junco', 'Irene Vallejo', 9689877, 464, 8, '2026-02-01', '2026-02-20'],
  ['Dune', 'Frank Herbert', 15278237, 604, 9, '2026-05-01', '2026-05-20'],
  ['Rayuela', 'Julio Cortázar', 15103307, 633, 7, '2026-08-15', '2026-09-01'],
  ['El amor en los tiempos del cólera', 'Gabriel García Márquez', 15224051, 451, 8, '2026-11-16', '2026-11-27'],
  ['Crimen y castigo', 'Fiódor Dostoievski', 10095295, 671, 9, '2026-12-07', '2026-12-18'],
  ['El principito', 'Antoine de Saint-Exupéry', 14994367, 96, 8, '2026-12-19', '2026-12-20'],
  ['La ciudad y los perros', 'Mario Vargas Llosa', 12518806, 394, 7, '2026-06-22', '2026-07-01'],
]

function backup(n: number) {
  const books = []
  const readings = []
  for (let i = 0; i < n; i++) {
    const [title0, author, cover, pages, rating, start, end] = BOOKS[i % BOOKS.length]!
    // Con 6 libros, un favorito de título largo (se cortaba en la tipográfica).
    const title = n === 6 && i === 0 ? 'Club del Misterio número 037: Goldfinger, una aventura de James Bond' : title0
    const id = `b${i}`
    books.push({
      id,
      updatedAt: 1,
      deleted: 0,
      editionPinned: false,
      language: 'es',
      title,
      authors: [author],
      coverId: cover ?? undefined,
      pages,
      status: 'read',
      rating: i === 0 ? rating : Math.min(rating, 9),
      notes: '',
      progressUnit: null,
      addedAt: '2025-12-01',
      source: 'manual',
      countries: [
        [
          'España',
          'México',
          'Argentina',
          'Chile',
          'Estados Unidos',
          'Rusia',
          'Corea del Sur',
          'Francia',
          'Reino Unido',
          'Colombia',
          'Perú',
        ][i % 11],
      ],
      enrichedAt: 1,
    })
    readings.push({ id: `r${i}`, bookId: id, start, end, result: 'finished', progress: [], updatedAt: 1, deleted: 0 })
  }
  // Una relectura.
  readings.push({
    id: 'old',
    bookId: 'b0',
    start: '2015-03-12',
    end: '2015-04-09',
    result: 'finished',
    progress: [],
    updatedAt: 1,
    deleted: 0,
  })
  return { format: 'incipit-backup', version: 2, exportedAt: '2026-12-21T10:00:00Z', books, readings }
}

for (const n of [4, 6, 12, 45, 120]) {
  test(`muestras con ${n} libros`, async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-21T10:00:00+01:00'))
    await page.goto('/ajustes')
    await page
      .getByLabel(/Importar copia/)
      .setInputFiles({ name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup(n))) })
    await expect(page.getByRole('status')).toContainText('Copia importada')
    await page.getByRole('link', { name: 'Resumen' }).click()
    for (const [tpl, tplLabel] of [
      ['e', 'Completa'],
      ['tipo', 'Tipográfica'],
      ['muro', 'Muro'],
      ['cal', 'Calendario'],
    ] as const) {
      await page.getByRole('group', { name: 'Plantilla' }).getByRole('button', { name: tplLabel }).click()
      for (const [format, label] of [
        ['916', '9:16'],
        ['45', '4:5'],
        ['11', '1:1'],
      ] as const) {
        await page.getByRole('group', { name: 'Formato' }).getByRole('button', { name: label }).click()
        const t0 = Date.now()
        await page.getByRole('button', { name: 'Crear la imagen' }).click()
        const img = page.locator('img.export-preview')
        await expect(img).toBeVisible({ timeout: 300_000 })
        const ms = Date.now() - t0
        // (La barra de pestañas fija tapa el enlace al hacer scroll automático: clic directo.)
        const [download] = await Promise.all([
          page.waitForEvent('download', { timeout: 30_000 }),
          page.getByRole('link', { name: 'Descargar' }).dispatchEvent('click'),
        ])
        const path = `${DIR}/resumen-${tpl}-${format}-${n}.png`
        await download.saveAs(path)
        const size = await img.evaluate((i: HTMLImageElement) => `${i.naturalWidth}x${i.naturalHeight}`)
        console.log(`${n} libros, ${tplLabel} ${label}: ${size}, ${ms} ms`)
        writeFileSync(`${DIR}/.log`, `${n} ${tpl} ${format} ${size} ${ms}\n`, { flag: 'a' })
      }
    }
  })
}
