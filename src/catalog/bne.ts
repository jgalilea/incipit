/**
 * Catálogo de la Biblioteca Nacional de España, por ISBN (SRU de
 * catalogo.bne.es, con CORS). Medido con la biblioteca real (analisis.md §9):
 * tiene el 87 % de las ediciones de España, con títulos y páginas más fiables
 * que Open Library («El principito» y no «Principito»; «Jurassic Park» cuando
 * la edición se tituló así). No tiene portadas ni sinopsis, ni sagas; sí el género y las materias
 * (campos 655 y 653).
 * Solo se envía el ISBN.
 */
import { catalogFetch, type FetchOptions } from './openLibrary'
import { tokens } from './text'

export interface BneRecord {
  title: string
  /** El autor principal (campo 100), como «Nombre Apellidos». */
  author?: string
  pages?: number
  publisher?: string
  year?: number
  /** Género o forma (655) y materias libres (653), para los géneros. */
  genres?: string[]
}

/** Entidades XML, en una sola pasada (antes «&amp;lt;» acababa en «<») y también las numéricas («&#233;» → «é»). */
export const unescape = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#(\d+)|#x([\da-f]+));/gi, (all, name: string, dec?: string, hex?: string) => {
    if (dec) return String.fromCodePoint(Number(dec))
    if (hex) return String.fromCodePoint(parseInt(hex, 16))
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] ?? all
  })

/** «Vidal, Inés,» → «Inés Vidal»: la BNE guarda los autores por el apellido. */
export function authorName(marc: string | undefined): string | undefined {
  const clean = (marc ?? '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+\./g, '')
    .replace(/[\s,;:/]+$/, '')
    .trim()
  const [last, ...first] = clean.split(',')
  const name = [first.join(',').trim(), last!.trim()].filter(Boolean).join(' ')
  // Sin el punto final, salvo el de una inicial («J. R. R.»).
  return name.replace(/(\p{L}{2,})\.$/u, '$1') || undefined
}

/** Primer registro MARC de la respuesta SRU (sin DOMParser: funciona también en las pruebas). */
export function parseMarc(xml: string): BneRecord | null {
  // El registro MARC, con o sin prefijo («marc:record») y con los atributos en cualquier orden.
  const rec = xml.split(/<(?:\w+:)?record\b[^>]*xmlns(?::\w+)?="http:\/\/www\.loc\.gov\/MARC21\/slim"[^>]*>/)[1]
  if (!rec) return null
  const field = (tag: string) => {
    const m = rec.match(new RegExp(`<(?:\\w+:)?datafield[^>]*tag="${tag}"[^>]*>([\\s\\S]*?)</(?:\\w+:)?datafield>`))
    if (!m) return null
    return Object.fromEntries([...m[1]!.matchAll(/code="(.)"[^>]*>([^<]*)</g)].map((s) => [s[1]!, unescape(s[2]!.trim())]))
  }
  const t = field('245')
  // 245 $a es el título; el resto (subtítulo, mención de autor) no hace falta.
  const title = (t?.a ?? '').replace(/\s*[/:;=.,]\s*$/, '').trim()
  if (!title) return null
  // Se repiten: todos sus $a.
  const genres = [...rec.split(/<\/(?:\w+:)?record>/)[0]!.matchAll(/<(?:\w+:)?datafield[^>]*tag="(?:655|653)"[^>]*>([\s\S]*?)<\/(?:\w+:)?datafield>/g)].flatMap(
    (m) => [...m[1]!.matchAll(/code="a"[^>]*>([^<]*)</g)].map((s) => unescape(s[1]!.trim())).filter(Boolean),
  )
  const author = authorName(field('100')?.a)
  const imprint = field('264') ?? field('260')
  return {
    title,
    pages: Number(field('300')?.a?.match(/(\d+)\s*p/)?.[1]) || undefined,
    publisher: imprint?.b?.replace(/[,;:]\s*$/, '').trim() || undefined,
    year: Number(imprint?.c?.match(/\d{4}/)?.[0]) || undefined,
    ...(genres.length ? { genres } : {}),
    ...(author ? { author } : {}),
  }
}

export async function bneByIsbn(isbn: string, opts: FetchOptions = {}): Promise<BneRecord | null> {
  const url = `https://catalogo.bne.es/view/sru/34BNE_INST?version=1.2&operation=searchRetrieve&maximumRecords=1&query=alma.isbn=${encodeURIComponent(isbn)}`
  const xml = await catalogFetch<string>(url, { persist: true, retries: 2, text: true, ...opts, headers: { Accept: 'text/xml' } })
  return xml ? parseMarc(xml) : null
}

/**
 * ¿Es fiable el título de la BNE para este libro? A veces un ISBN apunta a
 * otro libro (en la prueba real, «Binti» salía como «Casa», y un tercer tomo
 * con el título del primero): se acepta solo si la mayoría de sus palabras
 * están en alguno de los títulos que ya se conocen del libro.
 */
export function bneTitleFits(bneTitle: string, known: string[]): boolean {
  const words = [...new Set(tokens(bneTitle).filter((w) => w.length > 2))]
  if (!words.length) return false
  return known.some((k) => {
    const theirs = new Set(tokens(k))
    return words.filter((w) => theirs.has(w)).length / words.length >= 0.6
  })
}
