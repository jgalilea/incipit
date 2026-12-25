/**
 * Imagen del resumen para compartir, dibujada con canvas 2D (sin
 * dependencias: Satori + resvg pesaban 1,8 MB comprimidos).
 *
 * Plantilla E (bocetos/e-propuesta.html): fondo del color de acento, la cifra
 * de libros en grande, el favorito al lado, todas las portadas en mosaico,
 * páginas por mes y cuatro datos. Se diseña sobre un lienzo de 360 px de ancho
 * (como el boceto) y se dibuja a escala ×6: 2160 px, el doble de lo que usan
 * las redes, para que aguante el zoom. La imagen no depende del tema de la app.
 */
import { accentById } from '../lib/appearance'
import type { AccentId } from '../lib/model'

export type ExportFormat = '916' | '45' | '11'

export const FORMATS: Record<ExportFormat, { name: string; width: number; height: number }> = {
  '916': { name: 'Historia 9:16', width: 2160, height: 3840 },
  '45': { name: 'Publicación 4:5', width: 2160, height: 2700 },
  '11': { name: 'Cuadrado 1:1', width: 2160, height: 2160 },
}

/** Escala del diseño (360 px de ancho) a la imagen (2160 px). */
const S = 6

export interface ExportCover {
  title: string
  author?: string
  coverId?: number
}

export type Template = 'e' | 'tipo' | 'muro' | 'cal' | 'gen'

export const TEMPLATES: Record<Template, string> = {
  e: 'Completa',
  tipo: 'Tipográfica',
  muro: 'Muro',
  cal: 'Calendario',
  gen: 'Géneros',
}

export interface ExportData {
  heading: string
  period: string
  books: number
  /** Filas del calendario: cada mes (o año, en periodos largos) con lo terminado en él. */
  rows: { label: string; pages: number; best: boolean; covers: ExportCover[] }[]
  favorite?: ExportCover & { rating: number }
  covers: ExportCover[]
  months: { letter: string; pages: number }[]
  bestMonth?: string
  stats: { label: string; value: string }[]
  footer: string
  /** La plantilla «Géneros»: cabecera, titular y libros por género principal, de más a menos. */
  genreHeading: string
  genreTitle: string
  genres: { name: string; count: number }[]
}

/** Una portada cargada (o null si no hay o falla: se dibuja la tipográfica). */
export type CoverLoader = (cover: ExportCover, minWidth: number) => Promise<CanvasImageSource | null>

function loadImage(url: string, timeout: number): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    const timer = setTimeout(() => resolve(null), timeout)
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      clearTimeout(timer)
      resolve(img.naturalWidth > 1 ? img : null)
    }
    img.onerror = () => {
      clearTimeout(timer)
      resolve(null)
    }
    img.src = url
  })
}

/**
 * Portadas de Open Library (tienen CORS: se pueden dibujar en el lienzo).
 * M (180 px) si basta para el tamaño real; si no, L. Open Library tarda a veces
 * mucho en servir la L la primera vez: si no llega en 15 s, se usa la M (que la
 * app ya tiene descargada) y, si tampoco, la portada tipográfica.
 */
export const loadOpenLibraryCover: CoverLoader = async (cover, minWidth) => {
  if (!cover.coverId) return null
  const url = (size: 'M' | 'L') => `https://covers.openlibrary.org/b/id/${cover.coverId}-${size}.jpg`
  if (minWidth > 180) {
    const large = await loadImage(url('L'), 15_000)
    if (large) return large
  }
  return loadImage(url('M'), 15_000)
}

/** Columnas y hueco para que quepan TODAS las portadas: las menos columnas posibles = las más grandes. */
export function mosaic(n: number, width: number, height: number) {
  const gap = n <= 24 ? 4 : n <= 60 ? 3 : 2
  for (let c = 1; c <= Math.max(1, n); c++) {
    const w = (width - (c - 1) * gap) / c
    const rows = Math.ceil(n / c)
    if (rows * w * 1.5 + (rows - 1) * gap <= height) return { cols: c, gap, w, rows }
  }
  return { cols: n, gap, w: (width - (n - 1) * gap) / n, rows: 1 }
}

const LAYOUT = {
  '916': {
    pad: [18, 20, 14],
    hero: [172, 116],
    favW: 52,
    favTitle: 15,
    bars: 62,
    barMax: 40,
    figure: true,
    grid: 2,
    statSize: 24,
    gapS: 14,
  },
  '45': {
    pad: [16, 18, 12],
    hero: [126, 86],
    favW: 40,
    favTitle: 13.5,
    bars: 44,
    barMax: 26,
    figure: true,
    grid: 4,
    statSize: 19,
    gapS: 10,
  },
  '11': {
    pad: [16, 18, 12],
    hero: [98, 66],
    favW: 30,
    favTitle: 12.5,
    bars: 30,
    barMax: 14,
    figure: false,
    grid: 4,
    statSize: 19,
    gapS: 10,
  },
} as const

const FONT = '"Inter Tight", "Helvetica Neue", Arial, sans-serif'

/** Prepara un lienzo a 2160 px con el sistema de coordenadas del diseño (×6). */
async function setup(format: ExportFormat) {
  const { width, height } = FORMATS[format]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.scale(S, S)
  await Promise.all([
    document.fonts.load(`800 100px ${FONT}`),
    document.fonts.load(`600 10px ${FONT}`),
    document.fonts.load(`700 10px ${FONT}`),
  ])
  return { canvas, ctx, W: width / S, H: height / S }
}

function textTools(ctx: CanvasRenderingContext2D) {
  const font = (weight: number, size: number, spacing = 0) => {
    ctx.font = `${weight} ${size}px ${FONT}`
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing * size}px`
  }
  const caps = (text: string, x: number, y: number, size = 8.5, align: CanvasTextAlign = 'left', alpha = 1) => {
    font(600, size, 0.04)
    ctx.globalAlpha = alpha
    ctx.textAlign = align
    ctx.fillText(text.toUpperCase(), x, y)
    ctx.globalAlpha = 1
    ctx.textAlign = 'left'
  }
  return { font, caps }
}

/** Carga todas las portadas avisando del progreso. */
async function loadAll(covers: ExportCover[], width: number, loadCover: CoverLoader, onProgress?: (done: number, total: number) => void) {
  let loaded = 0
  onProgress?.(0, covers.length)
  return Promise.all(
    covers.map((c) =>
      loadCover(c, width * S).then((img) => {
        onProgress?.(++loaded, covers.length)
        return img
      }),
    ),
  )
}

/** La imagen del resumen con la plantilla elegida. */
export async function renderSummary(
  data: ExportData,
  format: ExportFormat,
  accent: AccentId,
  loadCover: CoverLoader = loadOpenLibraryCover,
  onProgress?: (done: number, total: number) => void,
  template: Template = 'e',
): Promise<HTMLCanvasElement> {
  if (template === 'tipo') return renderTipo(data, format, accent)
  if (template === 'muro') return renderMuro(data, format, accent, loadCover, onProgress)
  if (template === 'cal') return renderCal(data, format, accent, loadCover, onProgress)
  if (template === 'gen') return renderGen(data, format, accent)
  return renderE(data, format, accent, loadCover, onProgress)
}

async function renderE(
  data: ExportData,
  format: ExportFormat,
  accent: AccentId,
  loadCover: CoverLoader,
  onProgress?: (done: number, total: number) => void,
): Promise<HTMLCanvasElement> {
  const { width, height } = FORMATS[format]
  const L = LAYOUT[format]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  // Todo se mide en px del diseño (360 de ancho) y se escala ×6.
  ctx.scale(S, S)
  const W = width / S
  const H = height / S
  await Promise.all([
    document.fonts.load(`800 100px ${FONT}`),
    document.fonts.load(`600 10px ${FONT}`),
    document.fonts.load(`700 10px ${FONT}`),
  ])

  const colors = accentById(accent).light
  const bg = colors.fill
  const ink = colors.on
  const line = withAlpha(ink, 0.45)

  const font = (weight: number, size: number, spacing = 0) => {
    ctx.font = `${weight} ${size}px ${FONT}`
    if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${spacing * size}px`
  }
  const caps = (text: string, x: number, y: number, size = 8.5, align: CanvasTextAlign = 'left', alpha = 1) => {
    font(600, size, 0.04)
    ctx.globalAlpha = alpha
    ctx.textAlign = align
    ctx.fillText(text.toUpperCase(), x, y)
    ctx.globalAlpha = 1
    ctx.textAlign = 'left'
  }
  const rule = (x: number, y: number, w: number, thick = 1, color = line) => {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, thick)
    ctx.fillStyle = ink
  }

  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ink
  ctx.textBaseline = 'alphabetic'

  const [pt, px, pb] = L.pad
  const innerW = W - 2 * px
  let y = pt

  // Cabecera
  caps(data.heading, px, y + 8, 8.5, 'left', 0.8)
  caps(data.period, W - px, y + 8, 8.5, 'right', 0.8)
  y += 15
  rule(px, y, innerW)
  y += 10

  // Cifra y favorito, alineados por abajo. Si el favorito es más alto que la
  // cifra (pasa con tres cifras en 4:5 y 1:1), el bloque crece hacia abajo.
  const heroSize = L.hero[String(data.books).length > 2 ? 1 : 0]!
  // −0,065 em: apretado como el boceto, pero sin que las cifras se rocen (a −0,075
  // quedaba una línea finísima entre el «1» y la siguiente que parecía un fallo).
  font(800, heroSize, -0.065)
  const heroText = String(data.books)
  const heroW = ctx.measureText(heroText).width
  const heroH = heroSize * 0.72
  const heroTop = y
  const coverH = L.favW * 1.5
  let favTitleLines: string[] = []
  let favH = 0
  let fx = 0
  let fw = 0
  if (data.favorite) {
    fx = px + Math.max(heroW + 6, innerW * 0.38)
    fw = W - px - fx - 12
    font(700, L.favTitle, -0.03)
    favTitleLines = wrap(ctx, data.favorite.title, fw, 2)
    // «Favorito» + portada + título + autor · nota
    favH = 10 + 6 + coverH + 4 + favTitleLines.length * L.favTitle * 1.05 + 11 + 4
  }
  const heroBottom = Math.max(heroTop + heroH + 9 + 10, heroTop + favH)
  const numBaseline = heroBottom - 19
  font(800, heroSize, -0.065)
  ctx.fillText(heroText, px - heroSize * 0.05, numBaseline)
  caps('Libros leídos', px, numBaseline + 9 + 8)

  if (data.favorite) {
    rule(fx, heroBottom - Math.max(favH, heroH + 19) + 4, 1, Math.max(favH, heroH + 19) - 4)
    let fy = heroBottom - 4
    font(600, 8.5, 0.04)
    // De abajo arriba: autor · nota, título, portada, «Favorito».
    // Si no cabe, se recorta el autor; la nota siempre se ve.
    const rating = ` · ${data.favorite.rating}/10`
    const meta = ellipsis(ctx, (data.favorite.author ?? '').toUpperCase(), fw - ctx.measureText(rating).width) + rating
    ctx.globalAlpha = 0.85
    ctx.fillText(meta, fx + 12, fy)
    ctx.globalAlpha = 1
    fy -= 11
    font(700, L.favTitle, -0.03)
    for (let i = favTitleLines.length - 1; i >= 0; i--) {
      ctx.fillText(favTitleLines[i]!, fx + 12, fy)
      fy -= L.favTitle * 1.05
    }
    fy -= 4
    const img = await loadCover(data.favorite, L.favW * S)
    drawCover(ctx, img, data.favorite, fx + 12, fy - coverH, L.favW, coverH)
    caps('Favorito', fx + 12, fy - coverH - 6)
  }
  y = heroBottom + L.gapS

  // Lo de abajo (meses, datos, pie) tiene altura fija; el mosaico ocupa lo que sobra.
  const statRows = L.grid === 2 ? 2 : 1
  const statsH = 12 + statRows * (7 + L.statSize + 4 + 8 + 8)
  // Sin ninguna lectura con fecha no hay barras: las portadas ocupan su sitio.
  const monthsH = data.months.length ? 10 + 10 + 6 + L.bars : 0
  const footH = 8 + 11
  const bottomH = monthsH + statsH + footH + pb
  const mosaicH = H - y - bottomH - L.gapS
  const m = mosaic(data.covers.length, innerW, mosaicH)
  const mosaicUsed = m.rows * m.w * 1.5 + (m.rows - 1) * m.gap
  // Lo que sobra se reparte arriba y abajo del mosaico.
  let my = y + Math.max(0, (mosaicH - mosaicUsed) / 2)
  let loaded = 0
  onProgress?.(0, data.covers.length)
  const imgs = await Promise.all(
    data.covers.map((c) =>
      loadCover(c, m.w * S).then((img) => {
        onProgress?.(++loaded, data.covers.length)
        return img
      }),
    ),
  )
  data.covers.forEach((c, i) => {
    const col = i % m.cols
    const row = Math.floor(i / m.cols)
    drawCover(ctx, imgs[i] ?? null, c, px + col * (m.w + m.gap), my + row * (m.w * 1.5 + m.gap), m.w, m.w * 1.5)
  })
  y = H - bottomH

  // Páginas por mes
  // En periodos largos, las barras van por año.
  if (data.months.length) {
    const byYear = /^\d{4}$/.test(data.rows[0]?.label ?? '')
    caps(byYear ? 'Páginas por año' : 'Páginas por mes', px, y + 8, 8.5, 'left', 0.85)
    if (data.bestMonth) caps(`${byYear ? 'Mejor año' : 'Mejor mes'} · ${data.bestMonth}`, W - px, y + 8, 8.5, 'right', 0.85)
    y += 16
    const max = Math.max(1, ...data.months.map((x) => x.pages))
    const best = data.months.reduce((b, x, i) => (x.pages > (data.months[b]?.pages ?? -1) ? i : b), 0)
    const cols = data.months.length
    const colGap = 4
    const colW = (innerW - (cols - 1) * colGap) / cols
    const baseY = y + L.bars - 10
    data.months.forEach((mo, i) => {
      const x = px + i * (colW + colGap)
      const h = mo.pages ? Math.max(2, (mo.pages / max) * L.barMax) : 2
      ctx.fillStyle = i === best && mo.pages ? ink : withAlpha(ink, 0.5)
      ctx.fillRect(x, baseY - h, colW, h)
      ctx.fillStyle = ink
      font(700, 8)
      ctx.textAlign = 'center'
      ctx.fillText(mo.letter, x + colW / 2, baseY + 9)
      if (i === best && mo.pages && L.figure) ctx.fillText(mo.pages.toLocaleString('es-ES'), x + colW / 2, baseY - h - 4)
      ctx.textAlign = 'left'
    })
    y += L.bars + 6
  }

  // Datos
  rule(px, y, innerW, 2, ink)
  y += 2
  const perRow = L.grid === 2 ? 2 : 4
  const cellW = innerW / perRow
  data.stats.forEach((st, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    const cx = px + col * cellW + (col ? (L.grid === 2 ? 12 : 10) : 0)
    const cy = y + row * (statsH / statRows)
    if (col) rule(px + col * cellW, cy, 1, statsH / statRows)
    font(700, L.statSize, -0.045)
    ctx.fillText(st.value, cx, cy + 7 + L.statSize * 0.78)
    caps(st.label, cx, cy + 7 + L.statSize + 4 + 7)
    if (L.grid === 2) rule(px, cy + statsH / statRows - 1, innerW)
  })
  y += statsH

  // Pie
  caps(data.footer, px, H - pb, 8.5, 'left', 0.75)
  font(800, 11, -0.04)
  ctx.globalAlpha = 0.75
  ctx.textAlign = 'right'
  ctx.fillText('incipit', W - px, H - pb)
  ctx.textAlign = 'left'
  ctx.globalAlpha = 1
  return canvas
}

/* ------------------------------------------------------- tipográfica */

const TIPO = {
  '916': { hero: 230, sub: 26, line: 30, bars: 40, favLines: 3 },
  '45': { hero: 160, sub: 22, line: 22, bars: 30, favLines: 2 },
  '11': { hero: 120, sub: 18, line: 17, bars: 0, favLines: 2 },
} as const

/**
 * Cartel suizo en blanco y negro, sin portadas: la cifra enorme, tres líneas
 * (páginas, nota, países), el favorito y las barras de los meses al pie. La
 * cifra crece hasta llenar el hueco que dejan las líneas (antes quedaba un
 * vacío grande en 9:16), y el favorito va a lo ancho en hasta dos líneas.
 */
async function renderTipo(data: ExportData, format: ExportFormat, accent: AccentId): Promise<HTMLCanvasElement> {
  const { canvas, ctx, W, H } = await setup(format)
  const { font, caps } = textTools(ctx)
  const T = TIPO[format]
  const colors = accentById(accent).light
  const ink = '#0b0b0b'
  const pad = 20
  const innerW = W - 2 * pad
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ink

  caps(data.heading, pad, pad + 8)
  caps(data.period, W - pad, pad + 8, 8.5, 'right')
  ctx.fillRect(pad, pad + 14, innerW, 2)

  // El favorito: a lo ancho, en una o dos líneas (tres en 9:16), encogiéndose hasta un 70 % si hace falta.
  const fav = data.favorite
  let favSize: number = T.line
  let favLines: string[] = []
  if (fav) {
    for (; favSize >= T.line * 0.7; favSize -= 1) {
      font(700, favSize, -0.045)
      favLines = wrap(ctx, fav.title, innerW, 99)
      if (favLines.length <= T.favLines) break
    }
    font(700, favSize, -0.045)
    favLines = wrap(ctx, fav.title, innerW, T.favLines)
  }
  const lineH = T.line + 14
  const favH = fav ? 10 + 12 + favLines.length * favSize * 1.02 + 6 : 0
  const barsH = T.bars && data.rows.length ? T.bars + 14 : 0

  // La cifra, tan grande como quepa a lo ancho y en el alto que queda libre.
  const numTop = pad + 26
  const subH = T.sub + 10
  font(800, 100, -0.07)
  const widthFit = ((innerW + 8) * 100) / ctx.measureText(String(data.books)).width
  const heightFit = (n: number) => (H - pad - (n * lineH + favH + barsH) - numTop - subH - 18) / 0.74
  // Si la cifra no puede crecer más a lo ancho (tres cifras), el hueco lo llena una cuarta línea (relecturas).
  const stats = data.stats.slice(0, heightFit(4) >= widthFit ? 4 : 3)
  const size = Math.max(T.hero * 0.5, Math.min(widthFit, heightFit(stats.length)))
  font(800, size, -0.07)
  const numBase = numTop + size * 0.72
  ctx.fillText(String(data.books), pad - size * 0.035, numBase)
  font(700, T.sub, -0.04)
  ctx.fillText(data.books === 1 ? 'libro leído' : 'libros leídos', pad, numBase + T.sub + 6)

  // De abajo arriba: barras, favorito y las tres líneas.
  let y = H - pad
  if (barsH) {
    const max = Math.max(1, ...data.rows.map((r) => r.pages))
    const gap = 4
    const colW = (innerW - (data.rows.length - 1) * gap) / data.rows.length
    data.rows.forEach((r, i) => {
      const h = r.pages ? Math.max(2, (r.pages / max) * T.bars) : 2
      ctx.fillStyle = r.best && r.pages ? colors.fill : '#d6d6d6'
      ctx.fillRect(pad + i * (colW + gap), y - h, colW, h)
    })
    ctx.fillStyle = ink
    y -= barsH
  }
  if (fav) {
    ctx.fillStyle = colors.text
    font(700, favSize, -0.045)
    const lh = favSize * 1.02
    favLines.forEach((l, i) => ctx.fillText(l, pad, y - 6 - (favLines.length - 1 - i) * lh))
    y -= 6 + favLines.length * lh
    caps('Favorito', pad, y - 2, 9)
    y -= 10 + 12
    ctx.fillStyle = ink
    ctx.fillRect(pad, y + 8, innerW, 1)
  }
  for (let i = stats.length - 1; i >= 0; i--) {
    const l = stats[i]!
    ctx.fillStyle = ink
    caps(l.label, W - pad, y - 4, 9, 'right')
    font(700, T.line, -0.045)
    ctx.fillText(ellipsis(ctx, l.value, innerW - 90), pad, y - 4)
    y -= lineH
    ctx.fillRect(pad, y + 2, innerW, 1)
  }
  return canvas
}

/* ------------------------------------------------------------- muro */

export interface WallLayout {
  cols: number
  rows: number
  /** Ancho y alto de cada portada (siempre 2:3: no se recorta ninguna). */
  w: number
  h: number
  /** Casillas libres al final de la última fila. */
  empty: number
  /** Hueco del texto de la placa (lo que no tapan las portadas es todo del acento). */
  box: { x: number; y: number; w: number; h: number }
  /** Escala del texto de la placa (0,6–1) para que quepa en su hueco. */
  scale: number
}

/**
 * Muro: todas las portadas **con su forma** (2:3, sin recortarlas: antes se
 * estiraban las casillas para llenar el lienzo y con pocos libros quedaban
 * casi cuadradas), tan grandes como quepan, arriba a la izquierda. Lo que
 * sobra (la franja de abajo, la de la derecha o las casillas libres de la
 * última fila) es la placa del acento; la cifra va en el hueco más grande.
 */
export function wallLayout(
  n: number,
  W: number,
  H: number,
  plateW: number,
  plateH: number,
  /** Lo que no encoge en la placa: los dos textos pequeños y los márgenes (solo encoge la cifra). */
  fixedH = 60,
): WallLayout {
  let best: (WallLayout & { score: number }) | null = null
  const count = Math.max(1, n)
  for (let cols = 1; cols <= count + 4; cols++) {
    const rows = Math.ceil(count / cols)
    const empty = rows * cols - count
    const fit = (w: number, hh: number) => Math.min(w / cols, hh / (rows * 1.5))
    // Tamaños posibles: lo más grande que cabe, o un poco menos para dejar sitio a la placa abajo o a la derecha.
    const sizes = new Set<number>()
    for (const k of [0, 0.85, 1]) {
      sizes.add(fit(W, H - k * plateH))
      sizes.add(fit(W - k * plateW, H))
    }
    for (const w of sizes) {
      if (w <= 0) continue
      const h = w * 1.5
      const gw = cols * w
      const gh = rows * h
      const boxes = [
        { x: 0, y: gh, w: W, h: H - gh }, // franja de abajo
        { x: gw, y: 0, w: W - gw, h: H }, // franja de la derecha
        ...(empty ? [{ x: (cols - empty) * w, y: (rows - 1) * h, w: W - (cols - empty) * w, h: H - (rows - 1) * h }] : []), // casillas libres
      ]
      for (const box of boxes) {
        // Solo encoge la cifra: el texto pequeño de arriba y de abajo ocupa siempre lo mismo.
        const scale = Math.min(1, box.w >= plateW ? 1 : (box.w - 32) / (plateW - 32), (box.h - fixedH) / (plateH - fixedH))
        if (scale < 0.6) continue
        // Cuanto más lienzo tapan las portadas, mejor. Peor si el texto de la placa queda pequeño o si
        // sobra color fuera de su hueco (una franja a la derecha y otra abajo, por ejemplo).
        const covered = (count * w * h) / (W * H)
        const loose = Math.max(0, 1 - covered - (box.w * box.h) / (W * H))
        const score = covered - 0.6 * loose - (scale >= 0.85 ? 0 : 0.06) + scale * 0.001
        if (!best || score > best.score) best = { cols, rows, w, h, empty, box, scale, score }
      }
    }
  }
  if (!best) {
    // No debería pasar (con muchas columnas siempre sobra una franja), pero por si acaso: una fila.
    const w = W / count
    return { cols: count, rows: 1, w, h: w * 1.5, empty: 0, box: { x: 0, y: w * 1.5, w: W, h: H - w * 1.5 }, scale: 0.6 }
  }
  const { score: _, ...layout } = best
  return layout
}

/** Todas las portadas, de borde a borde y sin recortar, con una placa del acento con la cifra. */
async function renderMuro(
  data: ExportData,
  format: ExportFormat,
  accent: AccentId,
  loadCover: CoverLoader,
  onProgress?: (done: number, total: number) => void,
): Promise<HTMLCanvasElement> {
  const { canvas, ctx, W, H } = await setup(format)
  const { font, caps } = textTools(ctx)
  const colors = accentById(accent).light

  // Lo que ocupa la placa como mínimo.
  const big = format === '11' ? 44 : 64
  const head = `${data.heading} · ${data.period}`
  font(800, big, -0.065)
  const numW = ctx.measureText(String(data.books)).width
  font(600, 8.5, 0.04)
  const headW = ctx.measureText(head.toUpperCase()).width
  const plateW = Math.max(numW, headW, 80) + 32
  const plateH = 14 + 9 + 8 + big * 0.78 + 8 + 9 + 12

  const fixedH = plateH - big * 0.78
  const L = wallLayout(data.covers.length, W, H, plateW, plateH, fixedH)
  // El fondo es la placa: lo que no tapan las portadas queda del acento.
  ctx.fillStyle = colors.fill
  ctx.fillRect(0, 0, W, H)
  const imgs = await loadAll(data.covers, L.w, loadCover, onProgress)
  data.covers.forEach((c, k) => drawCover(ctx, imgs[k] ?? null, c, (k % L.cols) * L.w, Math.floor(k / L.cols) * L.h, L.w, L.h))

  // El texto, en su hueco, pegado abajo a la izquierda.
  const box = L.box
  const base = big * L.scale
  font(800, base, -0.065)
  // Si el hueco es más grande de lo justo, la cifra crece hasta llenarlo (hasta el doble).
  const grow = Math.min(2, (box.w - 30) / Math.max(1, ctx.measureText(String(data.books)).width), (box.h - fixedH) / (base * 0.78))
  const size = base * Math.max(1, grow)
  const bottom = box.y + box.h
  ctx.fillStyle = colors.on
  caps(head, box.x + 16, bottom - 12 - 9 - 8 - size * 0.78 - 8)
  font(800, size, -0.065)
  ctx.fillText(String(data.books), box.x + 14 - size * 0.02, bottom - 12 - 9 - 8)
  caps(data.books === 1 ? 'Libro leído' : 'Libros leídos', box.x + 16, bottom - 12)
  return canvas
}

/* -------------------------------------------------------- calendario */

/** Los meses (o años, en periodos largos), cada uno con sus portadas y páginas. */
async function renderCal(
  data: ExportData,
  format: ExportFormat,
  accent: AccentId,
  loadCover: CoverLoader,
  onProgress?: (done: number, total: number) => void,
): Promise<HTMLCanvasElement> {
  const { canvas, ctx, W, H } = await setup(format)
  const { font, caps } = textTools(ctx)
  const colors = accentById(accent).light
  const ink = '#0b0b0b'
  const [pt, px, pb] = [18, 20, 14]
  const innerW = W - 2 * px
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)

  const big = format === '11' ? 40 : 56
  ctx.fillStyle = colors.text
  font(800, big, -0.06)
  ctx.textAlign = 'right'
  ctx.fillText(String(data.books), W - px, pt + big * 0.74)
  ctx.textAlign = 'left'
  ctx.fillStyle = ink
  caps(`${data.heading} · ${data.period}`, px, pt + big * 0.74)
  let y = pt + big * 0.74 + 8
  ctx.fillRect(px, y, innerW, 2)
  y += 2

  const footH = 20
  const rows = data.rows
  const rowH = (H - y - pb - footH) / Math.max(1, rows.length)
  const coverH = rowH * 0.82
  const coverW = coverH / 1.5
  const labelW = 30
  const pagesW = 64
  // Cuántas portadas caben por fila (las que no quepan se resumen con «+n»).
  const fit = Math.max(1, Math.floor((innerW - labelW - pagesW - 12 + 2) / (coverW + 2)))
  // Si no caben todas, las últimas casillas son para el «+n» (unos 20 de ancho).
  const reserve = Math.ceil(20 / (coverW + 2))
  const take = (r: (typeof rows)[number]) => (r.covers.length > fit ? Math.max(0, fit - reserve) : fit)
  const shown = rows.flatMap((r) => r.covers.slice(0, take(r)))
  const imgs = await loadAll(shown, coverW, loadCover, onProgress)
  let k = 0
  rows.forEach((r, i) => {
    const top = y + i * rowH
    const mid = top + rowH / 2
    ctx.fillStyle = ink
    caps(r.label, px, mid + 3)
    r.covers.slice(0, take(r)).forEach((c, j) => {
      drawCover(ctx, imgs[k++] ?? null, c, px + labelW + 6 + j * (coverW + 2), mid - coverH / 2, coverW, coverH)
    })
    if (r.covers.length > fit) {
      ctx.fillStyle = '#767676'
      font(700, 9)
      ctx.fillText(`+${r.covers.length - take(r)}`, px + labelW + 6 + take(r) * (coverW + 2) + 2, mid + 3)
    }
    ctx.fillStyle = r.best && r.pages ? colors.text : '#767676'
    font(700, 9)
    ctx.textAlign = 'right'
    // Con «págs.» para que se entienda qué es la columna.
    ctx.fillText(`${r.pages.toLocaleString('es-ES')} págs.`, W - px, mid + 3)
    ctx.textAlign = 'left'
    ctx.fillStyle = '#e6e6e6'
    ctx.fillRect(px, top + rowH - 1, innerW, 1)
  })
  ctx.fillStyle = ink
  const best = rows.find((r) => r.best && r.pages)
  caps(
    best ? `Páginas por ${rows.length > 1 && /^\d{4}$/.test(rows[0]!.label) ? 'año' : 'mes'} · mejor: ${best.label}` : 'Páginas por mes',
    px,
    H - pb,
  )
  font(800, 11, -0.04)
  ctx.textAlign = 'right'
  ctx.fillText('incipit', W - px, H - pb)
  ctx.textAlign = 'left'
  return canvas
}

/* ----------------------------------------------------------- géneros */

const GEN = {
  '916': { title: 58, rows: [30, 23, 18], pad: 14 },
  '45': { title: 48, rows: [26, 20, 16], pad: 10 },
  '11': { title: 38, rows: [21, 17, 14], pad: 8 },
} as const

/** Alto de una fila: la letra, el filete y el aire. */
const genRowHeight = (size: number, pad: number) => size + pad
/** Encoger las filas más que esto ya no se lee: las que no quepan se resumen. */
const GEN_MIN_SCALE = 0.62

/**
 * Cuántas filas de géneros caben en `available` y a qué escala: primero se encogen (hasta
 * `GEN_MIN_SCALE`) y, si aún no caben, se dejan las primeras y una línea con las que faltan.
 */
export function genreRows(count: number, format: ExportFormat, available: number): { shown: number; scale: number } {
  const { rows, pad } = GEN[format]
  const height = (n: number) =>
    Array.from({ length: n }, (_, i) => genRowHeight(rows[Math.min(i, rows.length - 1)]!, pad)).reduce((a, b) => a + b, 0)
  const scale = Math.min(1, available / Math.max(1, height(count)))
  if (scale >= GEN_MIN_SCALE) return { shown: count, scale }
  // La línea de «y n más» ocupa como una fila de las pequeñas.
  const more = genRowHeight(rows[2], pad)
  let shown = count - 1
  while (shown > 1 && (height(shown) + more) * GEN_MIN_SCALE > available) shown--
  return { shown, scale: Math.min(1, available / (height(shown) + more)) }
}

/** Sobre el acento: un titular con el género principal y, abajo, cada género con sus libros. */
async function renderGen(data: ExportData, format: ExportFormat, accent: AccentId): Promise<HTMLCanvasElement> {
  const { canvas, ctx, W, H } = await setup(format)
  const { font, caps } = textTools(ctx)
  const colors = accentById(accent).light
  const L = GEN[format]
  const pad = 20
  const innerW = W - 2 * pad
  ctx.fillStyle = colors.fill
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = colors.on

  caps(data.genreHeading, pad, pad + 8)
  caps(data.period, W - pad, pad + 8, 8.5, 'right')
  ctx.fillRect(pad, pad + 14, innerW, 1)

  // El titular, en tres líneas como mucho y sin que ninguna palabra se salga.
  let size: number = L.title
  let lines: string[] = []
  for (; size > 18; size -= 1) {
    font(800, size, -0.055)
    lines = wrap(ctx, data.genreTitle, innerW, 99)
    if (lines.length <= 3 && lines.every((l) => ctx.measureText(l).width <= innerW)) break
  }
  let y = pad + 24 + size * 0.8
  for (const line of lines) {
    ctx.fillText(line, pad - size * 0.02, y)
    y += size * 0.95
  }

  const footY = H - pad
  const bottom = footY - 22
  const { shown, scale } = genreRows(data.genres.length, format, bottom - (y - size * 0.95 + 18))
  const rest = data.genres.length - shown
  const sizes = data.genres.slice(0, shown).map((_, i) => L.rows[Math.min(i, L.rows.length - 1)]! * scale)
  const moreSize = rest ? L.rows[2] * scale : 0
  // Pegadas abajo: el hueco que sobra queda entre el titular y la lista.
  let top = bottom - sizes.reduce((a, s) => a + genRowHeight(s, L.pad * scale), 0) - (rest ? genRowHeight(moreSize, L.pad * scale) : 0)
  data.genres.slice(0, shown).forEach((g, i) => {
    const h = genRowHeight(sizes[i]!, L.pad * scale)
    ctx.fillRect(pad, top, innerW, i ? 1 : 2)
    let s = sizes[i]!
    font(700, s, -0.035)
    const count = g.count.toLocaleString('es-ES')
    const countW = ctx.measureText(count).width
    // Un nombre largo se encoge hasta caber (no se corta).
    while (s > 8 && ctx.measureText(g.name).width > innerW - countW - 12) font(700, (s -= 0.5), -0.035)
    const base = top + h / 2 + sizes[i]! * 0.35
    ctx.fillText(g.name, pad, base)
    font(700, sizes[i]!, -0.035)
    ctx.textAlign = 'right'
    ctx.fillText(count, W - pad, base)
    ctx.textAlign = 'left'
    top += h
  })
  if (rest) {
    ctx.fillRect(pad, top, innerW, 1)
    font(700, moreSize, -0.02)
    ctx.fillText(rest === 1 ? 'y un género más' : `y ${rest} géneros más`, pad, top + genRowHeight(moreSize, L.pad * scale) / 2 + moreSize * 0.35)
  }

  caps(`${data.books.toLocaleString('es-ES')} ${data.books === 1 ? 'libro' : 'libros'}`, pad, footY)
  font(800, 11, -0.04)
  ctx.textAlign = 'right'
  ctx.fillText('incipit', W - pad, footY)
  ctx.textAlign = 'left'
  return canvas
}

/** Portada (recortada a 2:3) o la tipográfica de respaldo. */
function drawCover(
  ctx: CanvasRenderingContext2D,
  img: CanvasImageSource | null,
  c: ExportCover,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  if (img) {
    const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width
    const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height
    // object-fit: cover
    const scale = Math.max(w / iw, h / ih)
    const sw = w / scale
    const sh = h / scale
    ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h)
    return
  }
  ctx.fillStyle = '#0b0b0b'
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#f2f2f2'
  const size = Math.max(3, w * 0.13)
  ctx.font = `700 ${size}px ${FONT}`
  const lines = wrap(ctx, c.title, w * 0.82, 4)
  lines.forEach((l, i) => ctx.fillText(l, x + w * 0.09, y + w * 0.09 + size * (i + 0.9)))
  if (c.author) {
    ctx.fillStyle = '#9b9b9b'
    ctx.font = `500 ${size * 0.62}px ${FONT}`
    ctx.fillText(ellipsis(ctx, c.author, w * 0.82), x + w * 0.09, y + h - w * 0.09)
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (ctx.measureText(next).width > width && line) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines)
    kept[maxLines - 1] = ellipsis(ctx, `${kept[maxLines - 1]} ${lines.slice(maxLines).join(' ')}`, width)
    return kept
  }
  return lines
}

function ellipsis(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let t = text
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}
