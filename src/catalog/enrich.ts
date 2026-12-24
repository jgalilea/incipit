/**
 * Completa un libro con Wikidata y la BNE, después de emparejarlo con Open
 * Library (decidido con el usuario el 22-12-2026; medido en analisis.md §9):
 *  - Wikidata: saga y número (nombre en español si existe), país del autor,
 *    título en español y artículo de la Wikipedia en español.
 *  - Open Library (sus ediciones, ya guardadas al emparejar): la saga si
 *    Wikidata no la tiene, o su número si Wikidata no lo trae (olSeries.ts).
 *  - BNE: título y páginas de las ediciones de España, más fiables que los de
 *    Open Library.
 * Todo es opcional: si una fuente falla o no tiene el libro, se sigue igual.
 */
import { db } from '../db/db'
import { stamp } from '../db/repo'
import type { Book } from '../lib/model'
import { toWork } from './apply'
import { bneByIsbn, bneTitleFits } from './bne'
import { isSpanishIsbn } from './language'
import { CatalogError, getAuthor, getEditions, getWork, type FetchOptions } from './openLibrary'
import { sameSeries, seriesFromEditions } from './olSeries'
import { splitTitle } from './text'
import { findWikidata, type WikidataInfo } from './wikidata'
import { latinAuthorsOfWork, romanizeWith } from './authors'
import { isLatinName } from '../lib/names'
import { AUTHORS_FIX, ENRICH_FIX } from './enrichState'

/**
 * Los ids de Wikidata de los autores de una obra (vienen en sus fichas de Open Library) y su título. Si
 * falla la obra, lanza el error; si falla algún autor, `complete` es false (no es lo mismo que no tener id).
 */
export async function authorQidsOf(workId: string, opts: FetchOptions = {}): Promise<{ qids: string[]; title?: string; complete: boolean }> {
  const o = { persist: true, ...opts }
  const work = await getWork(workId, o)
  const keys = (work?.authors ?? [])
    .map((a) => a.author?.key)
    .filter((k): k is string => !!k)
    .slice(0, 3)
  let complete = true
  const authors = await Promise.all(
    keys.map((k) =>
      getAuthor(k, o).catch(() => {
        complete = false
        return null
      }),
    ),
  )
  return { qids: authors.map((a) => a?.remote_ids?.wikidata).filter((q): q is string => !!q), title: work?.title, complete }
}

/** La obra en Wikidata a partir de la de Open Library (con sus autores). */
export async function wikidataForWork(workId: string, titles: string[], opts: FetchOptions = {}, notLinked = false): Promise<WikidataInfo | null> {
  const o = { persist: true, ...opts }
  const { qids, title, complete } = await authorQidsOf(workId, o)
  // Sin enlace directo y sin ids de sus autores, no hay forma de encontrarla: ni se pregunta.
  const found = notLinked && !qids.length ? null : await findWikidata(workId, qids, [...titles, title ?? ''], o, notLinked)
  // Si no salió y faltó algún autor (Open Library falló), no es «no está»: se reintentará otro día.
  if (!found && !complete) throw new CatalogError('No se pudo leer algún autor en Open Library', 'server')
  return found
}

/** Los cambios que aportan las fuentes a un libro (sin escribir nada). */
export async function enrichment(
  book: Book,
  opts: FetchOptions = {},
  /**
   * Lo que ya se trajo de Wikidata para varias obras a la vez (la cola, de 20 en 20): sin volver a preguntar.
   * Una obra con null es que ya se buscó (también por autor y título) y no está.
   */
  known?: Map<string, WikidataInfo | null>,
): Promise<{ patch: Partial<Book>; wd: WikidataInfo | null; failed: boolean }> {
  const titles = [book.title, book.match?.sourceTitle ? splitTitle(book.match.sourceTitle).title : ''].filter(Boolean)
  // Un fallo de red no es «no está»: se marca para volver a intentarlo otro día.
  let failed = false
  const soft = <T>(p: Promise<T>) =>
    p.catch(() => {
      failed = true
      return null
    })
  const foreign = !!book.workId && book.authors.some((a) => !isLatinName(a))
  const [wd, bne, workAuthors] = await Promise.all([
    !book.workId
      ? null
      : known?.has(book.workId)
        ? (known.get(book.workId) ?? null)
        : // Si ya se preguntó por ella con las demás y no salió, no tiene enlace directo: solo por autor y título.
          soft(wikidataForWork(book.workId, titles, opts, !!known)),
    book.isbn && isSpanishIsbn(book.isbn) ? soft(bneByIsbn(book.isbn, opts)) : null,
    // Autores en otro alfabeto («Фёдор Достоевский»): se romanizan con los de su obra.
    foreign ? soft(latinAuthorsOfWork(book.workId!, opts)) : null,
  ])
  const patch: Partial<Book> = {}

  if (workAuthors) {
    const authors = romanizeWith(book.authors, workAuthors)
    if (authors.some((a, i) => a !== book.authors[i])) patch.authors = authors
  }

  if (bne) {
    const work = book.workId ? await db.works.get(book.workId) : undefined
    if (bneTitleFits(bne.title, [...titles, work?.title ?? '', wd?.titleEs ?? ''])) {
      patch.title = splitTitle(bne.title).title || bne.title
    }
    if (bne.pages) patch.pages = bne.pages
    if (!book.year && bne.year) patch.year = bne.year
    if (!book.publisher && bne.publisher) patch.publisher = bne.publisher
  }

  if (wd) {
    // Siempre se sustituyen (aunque vengan vacíos): los antiguos podían estar mal (ver enrichState.ts).
    patch.countries = wd.countries
    // La saga que escribió el usuario no se toca. La de Wikidata manda si está en
    // español; si solo está en inglés, se queda la de Goodreads si la había (la de
    // Open Library no: es el respaldo).
    if (wd.series && book.seriesSource !== 'manual' && (wd.series.spanish || !book.series || book.seriesSource === 'openlibrary')) {
      // El número que había vale si Wikidata no trae otro, salvo que fuera de otra saga de Open Library
      // («Mistborn · 1» no es «Cosmere · 1»).
      const keepIndex = book.seriesSource !== 'openlibrary' || sameSeries(book.series ?? '', wd.series.labels ?? [wd.series.name])
      patch.series = wd.series.name
      patch.seriesIndex = wd.series.index ?? (keepIndex ? book.seriesIndex : undefined)
      patch.seriesSource = 'wikidata'
    }
    // Sin edición en el catálogo, el título en español de la obra es mejor que el de Goodreads.
    if (!book.editionId && book.language === 'es' && wd.titleEs && !patch.title) patch.title = wd.titleEs
  }

  // Respaldo de Open Library, solo con la respuesta de Wikidata (si no respondió, se espera a otra pasada).
  const series = patch.series ?? book.series
  const fromWikidata = patch.seriesSource === 'wikidata' || (!patch.seriesSource && book.seriesSource === 'wikidata')
  const noSeries = !series && book.seriesSource !== 'manual'
  const noIndex = !!wd?.series && fromWikidata && !('seriesIndex' in patch ? patch.seriesIndex : book.seriesIndex)
  if (book.workId && !failed && (noSeries || noIndex)) {
    // Las ediciones ya se guardaron al emparejar el libro: casi nunca hace falta pedirlas.
    const editions = await getEditions(book.workId, { persist: true, ...opts, max: 200 }).catch(() => [])
    const ol = seriesFromEditions(editions)
    if (ol && noSeries) Object.assign(patch, { series: ol.name, seriesIndex: ol.index, seriesSource: 'openlibrary' })
    // El número, solo si es la misma saga (Open Library la nombra a menudo en inglés: «Tales of the Otori»).
    else if (ol && noIndex && sameSeries(ol.name, wd!.series!.labels ?? [wd!.series!.name])) patch.seriesIndex = ol.index
  }
  return { patch, wd, failed }
}

/** Completa un libro y lo guarda. Devuelve si cambió algo. */
export async function enrichBook(bookId: string, opts: FetchOptions = {}, known?: Map<string, WikidataInfo | null>): Promise<boolean> {
  const book = await db.books.get(bookId)
  if (!book || book.deleted) return false
  const { patch, wd, failed } = await enrichment(book, opts, known)
  if (wd && book.workId) {
    const work =
      (await db.works.get(book.workId)) ??
      (await getWork(book.workId, { persist: true, ...opts }).then((w) => (w ? toWork(w, book.authors) : null)))
    if (work) await db.works.put({ ...work, wikidataId: wd.item, titleEs: wd.titleEs, wikipediaEs: wd.wikipediaEs })
  }
  return db.transaction('rw', db.books, async () => {
    // Se relee: el usuario puede haber cambiado el libro mientras tanto.
    const current = await db.books.get(bookId)
    if (!current || current.deleted) return false
    // Si mientras tanto cambió la edición u obra (re-emparejado, cambio de idioma),
    // estos datos son de la anterior: se descartan y se completará de nuevo.
    if (current.editionId !== book.editionId || current.workId !== book.workId || current.isbn !== book.isbn) return false
    const fresh: Partial<Book> = {}
    for (const [k, v] of Object.entries(patch) as [keyof Book, unknown][]) {
      if (JSON.stringify(current[k]) !== JSON.stringify(v)) (fresh as Record<string, unknown>)[k] = v
    }
    // Nunca antes de las fechas de corte: con el reloj del dispositivo atrasado, el libro se volvería a
    // repasar en cada apertura de la app.
    const enrichedAt = Math.max(Date.now(), ENRICH_FIX + 1, AUTHORS_FIX + 1)
    await db.books.put({ ...current, ...fresh, enrichedAt: failed ? current.enrichedAt : enrichedAt, updatedAt: stamp() })
    return Object.keys(fresh).length > 0
  })
}
