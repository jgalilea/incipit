/**
 * Medidas de la fase 5 (antes y después de optimizar, con el mismo método). Solo informan: no hay
 * presupuestos. Los datos son sintéticos y no se sale a la red.
 *
 *   npm run build && MEDIR=antes npx playwright test medidas
 *
 * Deja los resultados en datos/medidas/<nombre de MEDIR>/ (git lo ignora). MEDIR_LIBROS=300,1000 limita
 * los tamaños.
 *
 * - Pantallas: CPU ×4, mediana de 3, cada vuelta recargando la app. El tiempo se mide dentro de la página,
 *   desde la acción hasta el fotograma siguiente al que enseña el resultado.
 * - Portadas ya descargadas (como en un móvil que lleva tiempo con la app): JPEG sintéticos en la caché del
 *   service worker, así ninguna petición sale ni pasa por Playwright.
 * - Llamadas: cada petición a un sitio de fuera tarda un retraso fijo (RETRASO), sin CPU frenada.
 */
import { expect, test, type BrowserContext, type CDPSession, type Page } from '@playwright/test'
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { syntheticBackup } from './biblioteca'
import { mockOpenLibrary } from './catalog'

const MEDIR = process.env.MEDIR
test.skip(!MEDIR, 'MEDIR=nombre para medir')

const NAME = MEDIR === '1' ? new Date().toISOString().slice(0, 16).replace(/:/g, '') : (MEDIR ?? '')
const DIR = fileURLToPath(new URL(`../../datos/medidas/${NAME}/`, import.meta.url))
const SIZES = (process.env.MEDIR_LIBROS ?? '300,1000,3000,5000').split(',').map(Number)
const REPS = 3
/** Lo que tarda cada petición a un sitio de fuera al contar llamadas. */
const RETRASO = 400
/** Una acción que tarde más que esto se da por perdida (y se apunta). */
const STEP_LIMIT = 180_000

const commit = () => execSync('git rev-parse --short HEAD').toString().trim()

function save(file: string, data: object) {
  mkdirSync(DIR, { recursive: true })
  writeFileSync(`${DIR}${file}.json`, JSON.stringify({ commit: commit(), date: new Date().toISOString(), ...data }, null, 2))
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

/**
 * Fija la fecha sin `page.clock`, que además sustituye `performance.now` y `requestAnimationFrame` (y
 * con eso no se mide nada de verdad).
 */
function fixDate(iso: string) {
  const fixed = Date.parse(iso)
  const Real = Date
  class Fixed extends Real {
    constructor(...args: unknown[]) {
      // @ts-expect-error: los mismos argumentos que Date
      super(...(args.length ? args : [fixed]))
    }
    static override now() {
      return fixed
    }
  }
  window.Date = Fixed as DateConstructor
}
const TODAY = '2026-12-21T10:00:00+01:00'

/* ------------------------------------------------------------ pantallas */

/** Lo que se hace en la página y lo que se espera ver. Se pasa como datos: se ejecuta dentro. */
interface Step {
  /** Selector en el que hacer clic (el primero cuyo texto contenga `text`, si se da). */
  click?: string
  text?: string
  /** Escribir en el primer campo que case, como lo haría el usuario. */
  fill?: { selector: string; value: string }
  back?: boolean
  /** Condición: cuántos hay de `selector` (al menos `min`, o exactamente `count`), o el texto del primero. */
  until: { selector: string; min?: number; count?: number; includes?: string; changesFrom?: string }
}

function inPage(step: Step & { limit: number }): Promise<number> {
  return new Promise((resolve, reject) => {
    const { selector, min, count, includes, changesFrom } = step.until
    const ready = () => {
      const all = document.querySelectorAll(selector)
      if (count !== undefined) return all.length === count
      if (all.length < (min ?? 1)) return false
      const first = all[0]?.textContent ?? ''
      if (includes !== undefined && !first.includes(includes)) return false
      return changesFrom === undefined || first !== changesFrom
    }
    const t0 = performance.now()
    if (step.click) {
      const el = [...document.querySelectorAll<HTMLElement>(step.click)].find((e) => !step.text || e.textContent?.includes(step.text))
      if (!el) return reject(new Error(`No está ${step.click} «${step.text ?? ''}»`))
      el.click()
    }
    if (step.fill) {
      const input = document.querySelector<HTMLInputElement>(step.fill.selector)!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, step.fill.value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    if (step.back) history.back()
    const check = () => {
      if (ready()) requestAnimationFrame(() => setTimeout(() => resolve(performance.now() - t0), 0))
      else if (performance.now() - t0 > step.limit) reject(new Error(`No llega ${selector}`))
      else requestAnimationFrame(check)
    }
    check()
  })
}

const run = (page: Page, step: Step) => page.evaluate(inPage, { ...step, limit: STEP_LIMIT })

/** Deja que acabe lo que va en segundo plano (precarga de portadas, efectos). */
async function settle(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = performance.now()
        const start = last
        // Hasta que pasen 500 ms sin tareas largas.
        const obs = new PerformanceObserver(() => (last = performance.now()))
        obs.observe({ type: 'longtask' })
        const check = () => {
          if (performance.now() - last > 500 || performance.now() - start > 30_000) {
            obs.disconnect()
            resolve()
          } else setTimeout(check, 100)
        }
        check()
      }),
  )
}

async function memory(cdp: CDPSession) {
  await cdp.send('HeapProfiler.collectGarbage')
  const { metrics } = await cdp.send('Performance.getMetrics')
  const get = (n: string) => metrics.find((m) => m.name === n)!.value
  return { heapMB: +(get('JSHeapUsedSize') / 1e6).toFixed(1), domNodes: get('Nodes') }
}

/** Las métricas de tiempo de Chromium (segundos acumulados), en ms. */
async function cpuTimes(cdp: CDPSession) {
  const { metrics } = await cdp.send('Performance.getMetrics')
  const get = (n: string) => metrics.find((m) => m.name === n)!.value * 1000
  return { task: get('TaskDuration'), script: get('ScriptDuration'), layout: get('LayoutDuration'), style: get('RecalcStyleDuration') }
}

/** Portadas JPEG sintéticas (24 distintas, con grano para que pesen como las de verdad) en la caché del service worker. */
async function fillCoverCache(page: Page, ids: number[], large: number[]) {
  return page.evaluate(
    async ({ ids, large }) => {
      const make = async (w: number, h: number, seed: number): Promise<Blob> => {
        const c = new OffscreenCanvas(w, h)
        const g = c.getContext('2d')!
        const grad = g.createLinearGradient(0, 0, w, h)
        grad.addColorStop(0, `hsl(${seed * 47}, 60%, 35%)`)
        grad.addColorStop(1, `hsl(${seed * 83}, 60%, 70%)`)
        g.fillStyle = grad
        g.fillRect(0, 0, w, h)
        let r = seed + 1
        for (let y = 0; y < h; y += 3)
          for (let x = 0; x < w; x += 3) {
            r = (r * 48271) % 2147483647
            g.fillStyle = `rgba(${r % 255},${(r >> 8) % 255},${(r >> 16) % 255},0.18)`
            g.fillRect(x, y, 3, 3)
          }
        return c.convertToBlob({ type: 'image/jpeg', quality: 0.82 })
      }
      const sizes = { M: [180, 270], L: [300, 450] } as const
      const bytes = { M: 0, L: 0 }
      for (const size of ['M', 'L'] as const) {
        const list = size === 'M' ? ids : large
        const blobs = await Promise.all(Array.from({ length: 24 }, (_, i) => make(sizes[size][0], sizes[size][1], i)))
        const cache = await caches.open(size === 'M' ? 'incipit-covers-v2' : 'incipit-covers-l-v1')
        for (let from = 0; from < list.length; from += 100)
          await Promise.all(
            list.slice(from, from + 100).map((id) => {
              const blob = blobs[id % 24]!
              bytes[size] += blob.size
              return cache.put(
                `https://covers.openlibrary.org/b/id/${id}-${size}.jpg`,
                new Response(blob, { headers: { 'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*' } }),
              )
            }),
          )
      }
      return { averageBytesM: Math.round(bytes.M / Math.max(1, ids.length)) }
    },
    { ids, large },
  )
}

const storage = (page: Page) =>
  page.evaluate(async () => {
    const e = (await navigator.storage.estimate()) as StorageEstimate & { usageDetails?: Record<string, number> }
    const mb = (n = 0) => +(n / 1e6).toFixed(2)
    return { totalMB: mb(e.usage), indexedDbMB: mb(e.usageDetails?.indexedDB), cachesMB: mb(e.usageDetails?.caches) }
  })

/**
 * Apunta cuándo llega la última portada de la imagen y cuánto tarda el PNG, sin cambiar la app. No vale el
 * primer `drawImage`: la del favorito se dibuja antes de pedir las del mosaico.
 */
function spyOnCanvas() {
  const w = window as unknown as { __img: Record<string, number> }
  w.__img = {}
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src')!
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(this: HTMLImageElement, value: string) {
      // Las de la imagen son sueltas (`new Image()`); las de la pantalla ya están en el documento.
      if (!this.isConnected && value.includes('covers.openlibrary.org'))
        // En captura: antes que el `onload` de la app, que con la última portada ya dibuja y crea el PNG.
        this.addEventListener('load', () => (w.__img.lastLoad = performance.now()), { once: true, capture: true })
      src.set!.call(this, value)
    },
  })
  const draw = CanvasRenderingContext2D.prototype.drawImage as (...a: unknown[]) => void
  CanvasRenderingContext2D.prototype.drawImage = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
    draw.apply(this, args)
    w.__img.draws = (w.__img.draws ?? 0) + 1
  }
  const toBlob = HTMLCanvasElement.prototype.toBlob
  HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
    const t0 = performance.now()
    // Obliga a pintar lo pendiente: así no se cuenta dentro del PNG.
    this.getContext('2d')!.getImageData(0, 0, 1, 1)
    const t1 = performance.now()
    w.__img.toBlob = t0
    w.__img.flush = t1 - t0
    toBlob.call(
      this,
      (blob) => {
        w.__img.png = performance.now() - t1
        w.__img.bytes = blob?.size ?? 0
        callback(blob)
      },
      type,
      quality,
    )
  }
}

/** Crea la imagen con la plantilla dada y devuelve el tiempo de cada parte. */
async function image(page: Page, cdp: CDPSession, template: string) {
  await page.evaluate(
    ({ template }) => {
      ;[...document.querySelectorAll<HTMLElement>('.export-controls button')].find((b) => b.textContent === template)!.click()
      ;(window as unknown as { __img: object }).__img = {}
    },
    { template },
  )
  await settle(page)
  const before = await cpuTimes(cdp)
  const r = await page.evaluate(
    (limit) =>
      new Promise<Record<string, number>>((resolve, reject) => {
        const w = window as unknown as { __img: Record<string, number> }
        const button = [...document.querySelectorAll<HTMLElement>('.actions button')].find((b) => b.textContent?.includes('Crear la imagen'))!
        const t0 = performance.now()
        button.click()
        const check = () => {
          const img = document.querySelector<HTMLImageElement>('img.export-preview')
          if (img) {
            const i = w.__img
            const total = performance.now() - t0
            const loaded = i.lastLoad
            resolve({
              total,
              // Sin portadas (plantilla tipográfica), todo es dibujo.
              covers: loaded ? loaded - t0 : 0,
              draw: i.toBlob! - (loaded ?? t0),
              flush: i.flush!,
              png: i.png!,
              pngBytes: i.bytes!,
              drawnCovers: i.draws ?? 0,
            })
          } else if (performance.now() - t0 > limit) reject(new Error('No llega la imagen'))
          else requestAnimationFrame(check)
        }
        check()
      }),
    STEP_LIMIT,
  )
  const after = await cpuTimes(cdp)
  return {
    ...r,
    cpuTask: after.task - before.task,
    cpuScript: after.script - before.script,
    cpuLayout: after.layout - before.layout + after.style - before.style,
  }
}

/** Cargar y decodificar esas mismas portadas sueltas, sin React ni lienzo: la referencia. */
const loadAlone = (page: Page, ids: number[]) =>
  page.evaluate(async (ids) => {
    const t0 = performance.now()
    const images = await Promise.all(
      ids.map(
        (id) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image()
            img.crossOrigin = 'anonymous'
            img.onload = () => resolve(img)
            img.onerror = () => reject(new Error(`portada ${id}`))
            img.src = `https://covers.openlibrary.org/b/id/${id}-M.jpg`
          }),
      ),
    )
    const t1 = performance.now()
    // Dibujarlas tal cual, como hace la app (se descodifican al dibujar, en el hilo principal)…
    const canvas = Object.assign(document.createElement('canvas'), { width: 2160, height: 3840 })
    const g = canvas.getContext('2d')!
    const cols = Math.ceil(Math.sqrt(images.length * 0.8))
    const width = 2160 / cols
    images.forEach((img, i) => g.drawImage(img, (i % cols) * width, Math.floor(i / cols) * width * 1.5, width, width * 1.5))
    g.getImageData(0, 0, 1, 1)
    const t2 = performance.now()
    // …y descodificarlas aparte (fuera del hilo principal y en paralelo).
    await Promise.all(images.map((i) => i.decode()))
    return { load: t1 - t0, draw: t2 - t1, decode: performance.now() - t2 }
  }, ids)

/** En qué se va el tiempo al crear la imagen: tiempo propio por archivo o función nativa (perfil de CPU). */
async function profile(cdp: CDPSession, act: () => Promise<unknown>) {
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 })
  await cdp.send('Profiler.start')
  await act()
  const { profile } = await cdp.send('Profiler.stop')
  const name = new Map(
    profile.nodes.map((n) => [n.id, n.callFrame.url ? n.callFrame.url.split('/').pop()!.replace(/-[\w-]{8}\.js$/, '.js') : n.callFrame.functionName]),
  )
  const self = new Map<string, number>()
  profile.samples!.forEach((id, i) => self.set(name.get(id)!, (self.get(name.get(id)!) ?? 0) + (profile.timeDeltas![i] ?? 0) / 1000))
  return Object.fromEntries(
    [...self]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([k, v]) => [k || '(anónima)', Math.round(v)]),
  )
}

const FILTER = '.screen input[type="search"]'

for (const n of SIZES) {
  test(`pantallas con ${n} libros`, async ({ browser, baseURL }) => {
    test.setTimeout(90 * 60_000)
    const context: BrowserContext = await browser.newContext({
      baseURL,
      locale: 'es-ES',
      timezoneId: 'Europe/Madrid',
      viewport: { width: 412, height: 839 },
      deviceScaleFactor: 2.625,
      isMobile: true,
      hasTouch: true,
      serviceWorkers: 'allow',
      // Las condiciones se evalúan dentro de la página.
      bypassCSP: true,
    })
    // Ninguna petición sale de la máquina (tampoco las del service worker).
    await context.route(/^https?:\/\/(?!localhost)/, (route) => route.abort())
    const page = await context.newPage()
    await page.addInitScript(fixDate, TODAY)
    await page.addInitScript(spyOnCanvas)
    const cdp = await context.newCDPSession(page)
    await cdp.send('Performance.enable')

    const backup = syntheticBackup(n)
    await page.goto('/ajustes')
    const t0 = Date.now()
    await page
      .getByLabel(/Importar copia/)
      .setInputFiles({ name: 'c.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) })
    await expect(page.getByRole('status')).toContainText('Copia importada', { timeout: STEP_LIMIT })
    const importMs = Date.now() - t0
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
    await page.reload()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

    const diskBefore = await storage(page)
    const withCover = backup.books.filter((b) => b.coverId)
    const coverIds = withCover.map((b) => b.coverId!)
    const covers = await fillCoverCache(
      page,
      coverIds,
      withCover.filter((b, i) => b.rating === 10 || i < 300).map((b) => b.coverId!),
    )
    const disk = { sinPortadas: diskBefore, conPortadas: await storage(page), portadas: coverIds.length, bytesPorPortadaM: covers.averageBytesM }

    const read = backup.books.filter((b) => b.status === 'read')
    const readCovers = read.filter((b) => b.coverId).map((b) => b.coverId!)
    const thisYear = new Set(backup.readings.filter((r) => r.result === 'finished' && r.end?.startsWith('2026')).map((r) => r.bookId)).size

    const times: Record<string, number[]> = {}
    const mem: Record<string, { heapMB: number; domNodes: number }> = {}
    const imageRuns: Record<string, Awaited<ReturnType<typeof image>>[]> = {}
    const alone: Awaited<ReturnType<typeof loadAlone>>[] = []
    let where: Record<string, number> | undefined
    const errors: string[] = []
    const note = (label: string, ms: number) => (times[label] ??= []).push(Math.round(ms))
    const step = async (label: string, s: Step) => note(label, await run(page, s))
    const flush = () => {
      const summary = Object.fromEntries(Object.entries(times).map(([k, v]) => [k, { median: median(v), runs: v }]))
      save(`pantallas-${n}`, {
        books: n,
        read: read.length,
        readInYear: thisYear,
        cpuThrottle: 4,
        importBackupMs: importMs,
        times: summary,
        memory: mem,
        disk,
        image: imageRuns,
        coversAlone: alone,
        imageProfile: where,
        errors,
      })
    }

    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    for (let rep = 0; rep < REPS; rep++) {
      try {
        // Arranque: desde la navegación hasta las estanterías y las portadas del año.
        await page.goto('/')
        await page.waitForFunction(
          // Los leídos del año van por tandas: se espera a la primera.
          (year) => document.querySelectorAll('.shelf-row').length === 4 && document.querySelectorAll('.library-side li').length >= year,
          Math.min(60, thisYear),
          { polling: 'raf', timeout: STEP_LIMIT },
        )
        note('Arranque en frío (Biblioteca)', await page.evaluate(() => performance.now()))
        await settle(page)
        mem['Biblioteca'] = await memory(cdp)

        await step('Abrir estante «Leídos»', { click: '.shelf-row', text: 'Leídos', until: { selector: '.book-item' } })
        await settle(page)
        await step('Estante: filtrar «número 99»', { fill: { selector: FILTER, value: 'número 99' }, until: { selector: '.book-item', includes: '99' } })
        await run(page, { fill: { selector: FILTER, value: '' }, until: { selector: '.book-item', min: Math.min(60, read.length) } })
        await settle(page)
        const first = () => page.locator('.book-item').first().textContent()
        await step('Estante: ordenar por nota', { click: '[aria-label="Ordenar"] button', text: 'Nota', until: { selector: '.book-item', changesFrom: (await first())! } })
        await step('Estante: cuadrícula', { click: '[aria-label="Ver en cuadrícula"]', until: { selector: '.shelf-grid li' } })
        await step('Estante: lista', { click: '[aria-label="Ver en lista"]', until: { selector: '.book-item' } })

        // Bajar hasta tener el estante entero cargado: lo que tarda la tanda más lenta.
        const batches = await page.evaluate(
          async ({ total, limit }) => {
            const out: number[] = []
            const count = () => document.querySelectorAll('.book-item').length
            const start = performance.now()
            while (count() < total && performance.now() - start < limit) {
              const before = count()
              const t = performance.now()
              window.scrollTo(0, document.body.scrollHeight)
              while (count() === before && performance.now() - t < 30_000) await new Promise((r) => requestAnimationFrame(r))
              await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
              out.push(performance.now() - t)
            }
            return { out, loaded: count(), ms: performance.now() - start }
          },
          { total: read.length, limit: STEP_LIMIT },
        )
        expect(batches.loaded).toBe(read.length)
        note('Estante entero: bajar hasta el final', batches.ms)
        note('Estante entero: la tanda más lenta', Math.max(...batches.out))
        await settle(page)
        mem['Estante entero cargado'] = await memory(cdp)
        await step('Estante entero: ordenar por título', { click: '[aria-label="Ordenar"] button', text: 'Título', until: { selector: '.book-item', changesFrom: (await first())! } })
        // Con otro orden la lista vuelve a las tandas: se ordena y se baja otra vez antes de lo demás.
        const loadAll = () =>
          page.evaluate(
            async ({ total, selector }) => {
              const start = performance.now()
              while (document.querySelectorAll(selector).length < total && performance.now() - start < 120_000) {
                window.scrollTo(0, document.body.scrollHeight)
                await new Promise((r) => requestAnimationFrame(r))
              }
              window.scrollTo(0, 0)
            },
            { total: read.length, selector: '.book-item, .shelf-grid li' },
          )
        await loadAll()
        await settle(page)
        await step('Estante entero: cuadrícula', { click: '[aria-label="Ver en cuadrícula"]', until: { selector: '.shelf-grid li' } })
        await step('Estante entero: lista', { click: '[aria-label="Ver en lista"]', until: { selector: '.book-item' } })
        await loadAll()
        await settle(page)
        await step('Estante entero: filtrar «número 99»', { fill: { selector: FILTER, value: 'número 99' }, until: { selector: '.book-item', includes: '99' } })
        await run(page, { fill: { selector: FILTER, value: '' }, until: { selector: '.book-item', min: Math.min(60, read.length) } })
        await loadAll()
        await settle(page)
        const shown = await page.locator('.book-item').count()
        await step('Estante entero: abrir un libro', { click: '.book-item', until: { selector: '.book-data' } })
        await settle(page)
        await step('Estante entero: volver atrás', { back: true, until: { selector: '.book-item', min: shown } })

        await page.goto('/')
        await expect(page.locator('.shelf-row').first()).toBeVisible({ timeout: STEP_LIMIT })
        await settle(page)
        await step('Resumen (año)', { click: '.tabbar a, nav a', text: 'Resumen', until: { selector: '.summary-covers li' } })
        await settle(page)
        await step('Resumen «Siempre»', {
          click: '[aria-label="Periodo"] button',
          text: 'Siempre',
          until: { selector: '.summary-covers li', min: Math.min(60, read.length) },
        })
        await settle(page)
        mem['Resumen «Siempre»'] = await memory(cdp)
        await step('Estadísticas «Siempre»', { click: '[aria-label="Vista"] button', text: 'Estadísticas', until: { selector: '.insights .pace-grid' } })
        await settle(page)
        await step('Estadísticas: abrir la barra de ficción', { click: '.insights button', text: 'Ficción', until: { selector: '.insights .book-bars-list li' } })
        await settle(page)
        await run(page, { click: '[aria-label="Periodo"] button', text: 'Año', until: { selector: '.insights input[type="checkbox"]' } })
        await settle(page)
        await step('Estadísticas: año, comparando', { click: '.insights input[type="checkbox"]', until: { selector: '.insights .book-bars em' } })
        await run(page, { click: '[aria-label="Vista"] button', text: 'Resumen', until: { selector: '.summary-hero' } })
        await run(page, { click: '[aria-label="Periodo"] button', text: 'Siempre', until: { selector: '.export-controls button' } })
        await settle(page)
        await step('Biblioteca (volver desde Resumen)', { click: '.tabbar a, nav a', text: 'Biblioteca', until: { selector: '.library-side li', min: Math.min(1, thisYear) } })
        await run(page, { click: '.tabbar a, nav a', text: 'Resumen', until: { selector: '.export-controls button' } })
        await settle(page)
        flush()
      } catch (e) {
        errors.push(`vuelta ${rep + 1}, pantallas: ${String(e).split('\n')[0]}`)
        flush()
      }

      // La imagen: «Completa», «Muro» y «Tipográfica» (sin portadas) en 9:16, con «Siempre».
      try {
        await page.goto('/resumen')
        await expect(page.locator('.export-controls button').first()).toBeVisible({ timeout: STEP_LIMIT })
        await run(page, { click: '[aria-label="Periodo"] button', text: 'Siempre', until: { selector: '.export-controls button' } })
        await settle(page)
        for (const template of ['Completa', 'Muro', 'Tipográfica']) (imageRuns[template] ??= []).push(await image(page, cdp, template))
        mem['Con la imagen creada'] = await memory(cdp)
        flush()
      } catch (e) {
        errors.push(`vuelta ${rep + 1}, imagen: ${String(e).split('\n')[0]}`)
        flush()
      }
    }

    // Referencias para leer la imagen: las portadas sueltas y el perfil de CPU de una creación.
    try {
      await page.goto('/ajustes')
      await settle(page)
      // Recargando cada vez: si no, salen de la memoria.
      for (let i = 0; i < REPS; i++) {
        await page.reload()
        await settle(page)
        alone.push(await loadAlone(page, readCovers))
      }
      await page.goto('/resumen')
      await expect(page.locator('.export-controls button').first()).toBeVisible({ timeout: STEP_LIMIT })
      await run(page, { click: '[aria-label="Periodo"] button', text: 'Siempre', until: { selector: '.export-controls button' } })
      await settle(page)
      where = await profile(cdp, () => image(page, cdp, 'Completa'))
    } catch (e) {
      errors.push(`referencias: ${String(e).split('\n')[0]}`)
    }
    flush()
    console.log(n, 'libros:', Object.entries(times).map(([k, v]) => `${k}: ${median(v)}`).join(' · '))
    if (errors.length) console.log(errors.join('\n'))
    await context.close()
  })
}

/* ------------------------------------------------------------- llamadas */

interface Call {
  url: string
  host: string
  start: number
  end: number
  bytes: number
}

/** La cadena más larga: cada petición va detrás de las que ya habían acabado cuando salió. */
function chain(calls: Call[]): number {
  const sorted = [...calls].sort((a, b) => a.start - b.start)
  const depth: number[] = []
  sorted.forEach((c, i) => (depth[i] = 1 + Math.max(0, ...sorted.slice(0, i).map((p, j) => (p.end <= c.start ? depth[j]! : 0)))))
  return Math.max(0, ...depth)
}

test('llamadas por recorrido', async ({ page, context }) => {
  test.setTimeout(10 * 60_000)
  await page.addInitScript(fixDate, TODAY)
  await mockOpenLibrary(page, { bulky: true })
  // El retraso, delante de las respuestas simuladas.
  await page.route(/^https?:\/\/(?!localhost)/, async (route) => {
    await new Promise((r) => setTimeout(r, RETRASO))
    await route.fallback()
  })

  let calls: Call[] = []
  let flying = 0
  let last = Date.now()
  const started = new Map<object, number>()
  const external = (url: string) => !url.startsWith('http://localhost') && url.startsWith('http')
  context.on('request', (r) => {
    if (!external(r.url())) return
    flying++
    last = Date.now()
    started.set(r, Date.now())
  })
  const done = async (r: import('@playwright/test').Request) => {
    const start = started.get(r)
    if (start === undefined) return
    const end = Date.now()
    const bytes = await r
      .response()
      .then((res) => res?.body())
      .then((b) => b?.length ?? 0)
      .catch(() => 0)
    flying--
    last = Date.now()
    calls.push({ url: r.url(), host: new URL(r.url()).host, start, end, bytes })
  }
  context.on('requestfinished', (r) => void done(r))
  context.on('requestfailed', (r) => void done(r))

  const flows: Record<string, object> = {}
  /** Lo pedido en recorridos anteriores. */
  const seen = new Set<string>()
  /** Hace algo, espera a que no quede nada pidiéndose (`quiet` ms) y apunta lo que se pidió. */
  const flow = async (name: string, act: () => Promise<unknown>, quiet = 4000) => {
    calls = []
    const t0 = Date.now()
    await act()
    const visible = Date.now() - t0
    last = Date.now()
    await expect.poll(() => flying === 0 && Date.now() - last > quiet, { timeout: 120_000, intervals: [200] }).toBe(true)
    const byHost: Record<string, number> = {}
    for (const c of calls) byHost[c.host] = (byHost[c.host] ?? 0) + 1
    const times = new Map<string, number>()
    for (const c of calls) times.set(c.url, (times.get(c.url) ?? 0) + 1)
    flows[name] = {
      requests: calls.length,
      byHost,
      repeated: [...times.values()].reduce((s, v) => s + v - 1, 0),
      askedBefore: calls.filter((c) => seen.has(c.url)).length,
      longestChain: chain(calls),
      bytes: calls.reduce((s, c) => s + c.bytes, 0),
      visibleMs: visible,
      allDoneMs: calls.length ? Math.max(...calls.map((c) => c.end)) - t0 : 0,
      calls: calls.map((c) => ({ url: c.url.slice(0, 200), start: c.start - t0, end: c.end - t0, bytes: c.bytes })),
    }
    calls.forEach((c) => seen.add(c.url))
  }

  const preview = page.locator('.hit-preview')
  await page.goto('/buscar')
  await flow('Buscar «dune»', async () => {
    await page.getByRole('searchbox').fill('dune')
    await expect(page.locator('.hits .hit').first()).toBeVisible()
  })
  await flow('Abrir el detalle del resultado', async () => {
    await page.locator('.hits .hit').first().click()
    await expect(preview).toContainText('Debolsillo', { timeout: 60_000 })
  })
  await flow('Añadir como «Leído»', async () => {
    await preview.getByRole('button', { name: 'Leído', exact: true }).click()
    await expect(page.locator('.hit-added')).toContainText('Añadido')
  })
  await flow('Abrir la ficha del añadido', async () => {
    await preview.getByRole('button', { name: 'Abrir ficha' }).click()
    await expect(page.locator('.book-data')).toBeVisible()
  })
  await flow('Volver atrás a la búsqueda', async () => {
    await page.goBack()
    await expect(page.locator('.hits .hit').first()).toBeVisible()
  })
  // Lo que ocupa en el dispositivo lo guardado de los catálogos.
  const stored = await page.evaluate(async () => {
    const req = indexedDB.open('incipit')
    const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)))
    const rows: { url: string; body: unknown }[] = await new Promise((r) => {
      const q = db.transaction('http').objectStore('http').getAll()
      q.onsuccess = () => r(q.result)
    })
    db.close()
    const size = (v: { body: unknown }) => new Blob([JSON.stringify(v.body)]).size
    return {
      responses: rows.length,
      bytes: rows.reduce((s, x) => s + size(x), 0),
      editionsBytes: rows.filter((x) => x.url.includes('/editions.json')).reduce((s, x) => s + size(x), 0),
    }
  })

  await page.goto('/importar')
  await page.getByLabel('Elegir el CSV de Goodreads').setInputFiles(fileURLToPath(new URL('./fixtures/goodreads.csv', import.meta.url)))
  await flow(
    'Importar el CSV de ejemplo',
    async () => {
      await page.getByRole('button', { name: /Importar/ }).click()
      await expect(page.getByRole('heading', { name: /Importación/ })).toBeVisible({ timeout: 60_000 })
    },
    // Wikidata, de fondo, cada 3 s.
    10_000,
  )
  save('llamadas', { delayMs: RETRASO, flows, storedAfterAdd: stored })
  for (const [k, v] of Object.entries(flows)) console.log(k, JSON.stringify({ ...v, calls: undefined }))
  console.log('guardado', JSON.stringify(stored))
})
