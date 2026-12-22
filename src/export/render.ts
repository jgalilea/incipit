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

export interface ExportData {
  heading: string
  period: string
  books: number
  favorite?: ExportCover & { rating: number }
  covers: ExportCover[]
  months: { letter: string; pages: number }[]
  bestMonth?: string
  stats: { label: string; value: string }[]
  footer: string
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
  '916': { pad: [18, 20, 14], hero: [172, 116], favW: 52, favTitle: 15, bars: 62, barMax: 40, figure: true, grid: 2, statSize: 24, gapS: 14 },
  '45': { pad: [16, 18, 12], hero: [126, 86], favW: 40, favTitle: 13.5, bars: 44, barMax: 26, figure: true, grid: 4, statSize: 19, gapS: 10 },
  '11': { pad: [16, 18, 12], hero: [98, 66], favW: 30, favTitle: 12.5, bars: 30, barMax: 14, figure: false, grid: 4, statSize: 19, gapS: 10 },
} as const

const FONT = '"Inter Tight", "Helvetica Neue", Arial, sans-serif'

export async function renderSummary(
  data: ExportData,
  format: ExportFormat,
  accent: AccentId,
  loadCover: CoverLoader = loadOpenLibraryCover,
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
  await Promise.all([document.fonts.load(`800 100px ${FONT}`), document.fonts.load(`600 10px ${FONT}`), document.fonts.load(`700 10px ${FONT}`)])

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
  const monthsH = 10 + 10 + 6 + L.bars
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
  caps('Páginas por mes', px, y + 8, 8.5, 'left', 0.85)
  if (data.bestMonth) caps(`Mejor mes · ${data.bestMonth}`, W - px, y + 8, 8.5, 'right', 0.85)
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

/** Portada (recortada a 2:3) o la tipográfica de respaldo. */
function drawCover(ctx: CanvasRenderingContext2D, img: CanvasImageSource | null, c: ExportCover, x: number, y: number, w: number, h: number) {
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
