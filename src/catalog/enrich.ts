/**
 * Completa un libro con Wikidata y la BNE, después de emparejarlo con Open
 * Library (decidido con el usuario el 22-12-2026; medido en analisis.md §9):
 *  - Wikidata: saga y número (nombre en español si existe), país del autor,
 *    título en español y artículo de la Wikipedia en español.
 *  - Open Library (sus ediciones, ya guardadas al emparejar): la saga si
 *    Wikidata no la tiene, o su número si Wikidata no lo trae (olSeries.ts).
 *  - BNE: título y páginas de las ediciones de España, más fiables que los de
 *    Open Library.
 *  - Géneros (solo los libros nunca completados): el de Wikidata, los de la BNE y los temas de
 *    Open Library (genreRules.ts); si no dan ninguno, el de su saga.
 * Todo es opcional: si una fuente falla o no tiene el libro, se sigue igual. Con los géneros, si falla
 * alguna fuente se guardan los de las demás y el libro queda pendiente para otro día.
 */
import { db } from '../db/db'
import { stamp, updateBook, type Snapshot } from '../db/repo'
import { withoutManual } from '../lib/manual'
import type { Book } from '../lib/model'
import { automatic } from '../sync/clocks'
import { toWork } from './apply'
import { bneByIsbn, bneTitleFits } from './bne'
import { isSpanishIsbn } from './language'
import { CatalogError, getAuthor, getEditions, getWork, type FetchOptions } from './openLibrary'
import { sameSeries, seriesFromEditions } from './olSeries'
import { splitTitle } from './text'
import { findWikidata, wikidataForWorks, wikidataGenres, type WikidataInfo } from './wikidata'
import { latinAuthorsOfWork, romanizeWith } from './authors'
import { isLatinName } from '../lib/names'
import { AUTHORS_FIX, ENRICH_FIX, wantsGenres } from './enrichState'
import { saveTried, triedKey } from './enrichTried'
import { genresFromSources, type GenreSources } from './genreRules'
import { GENRES, genresOf, type GenreId } from '../lib/genres'
import { normalize } from './text'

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
  /**
   * El género de Wikidata de varios elementos, ya pedido por la cola (de 50 en 50); null si esa
   * consulta falló. Lo que no esté se pregunta aquí.
   */
  knownGenres?: Map<string, string[]> | null,
): Promise<{ patch: Partial<Book>; wd: WikidataInfo | null; failed: boolean; partialGenres: boolean }> {
  const titles = [book.title, book.match?.sourceTitle ? splitTitle(book.match.sourceTitle).title : ''].filter(Boolean)
  // Un fallo de red no es «no está»: se marca para volver a intentarlo otro día.
  let failed = false
  const soft = <T>(p: Promise<T>) =>
    p.catch(() => {
      failed = true
      return null
    })
  // Si falla alguna fuente de géneros, valen los de las demás y el libro queda pendiente para otro día.
  const wants = wantsGenres(book)
  let genresFailed = false
  const forGenres = <T>(p: Promise<T>) =>
    soft(
      p.catch((e: unknown) => {
        genresFailed = true
        throw e
      }),
    )
  const foreign = !!book.workId && book.authors.some((a) => !isLatinName(a))
  const [wd, bne, workAuthors, olWork] = await Promise.all([
    !book.workId
      ? null
      : known?.has(book.workId)
        ? (known.get(book.workId) ?? null)
        : // Si ya se preguntó por ella con las demás y no salió, no tiene enlace directo: solo por autor y título.
          forGenres(wikidataForWork(book.workId, titles, opts, !!known)),
    book.isbn && isSpanishIsbn(book.isbn) ? forGenres(bneByIsbn(book.isbn, opts)) : null,
    // Autores en otro alfabeto («Фёдор Достоевский»): se romanizan con los de su obra.
    foreign ? soft(latinAuthorsOfWork(book.workId!, opts)) : null,
    // La ficha de la obra, con todos sus temas (casi siempre ya está guardada).
    wants && book.workId ? forGenres(getWork(book.workId, { persist: true, ...opts })) : null,
  ])
  const patch: Partial<Book> = {}
  let bneGenres: string[] | undefined

  if (workAuthors) {
    const authors = romanizeWith(book.authors, workAuthors)
    if (authors.some((a, i) => a !== book.authors[i])) patch.authors = authors
  }

  if (bne) {
    const work = book.workId ? await db.works.get(book.workId) : undefined
    if (bneTitleFits(bne.title, [...titles, work?.title ?? '', wd?.titleEs ?? ''])) {
      patch.title = splitTitle(bne.title).title || bne.title
      // Si el título no encaja, el ISBN es de otro libro: sus géneros tampoco valen.
      bneGenres = bne.genres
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
  if (wants) {
    let wdGenres: string[] | undefined
    if (wd) {
      wdGenres = knownGenres?.get(wd.item)
      if (knownGenres === null) failed = genresFailed = true
      else if (!wdGenres) wdGenres = (await forGenres(wikidataGenres([wd.item], opts)))?.get(wd.item)
    }
    const genres = autoGenresOf({ wikidata: wdGenres, bne: bneGenres, openLibrary: olWork?.subjects })
    // Vacío con una fuente caída no es «no tiene»: no se guarda (y así tampoco hereda el de la saga).
    if (!genresFailed || genres.ids.length) patch.genres = genres
  }
  return { patch, wd, failed, partialGenres: genresFailed }
}

const autoGenresOf = (sources: GenreSources): NonNullable<Book['genres']> => ({ ids: genresFromSources(sources), source: 'auto' })

/**
 * Los géneros que tendría una obra al añadirla (la ficha previa de Buscar), con las mismas fuentes que
 * al completarla: lo preguntado queda guardado y añadirla no lo repite. Vale con las que respondan.
 */
export async function previewGenres(
  of: { titles: string[]; subjects?: string[]; item?: string; isbn?: string },
  opts: FetchOptions = {},
): Promise<GenreId[]> {
  const o = { persist: true, ...opts }
  const [wikidata, bne] = await Promise.all([
    of.item ? wikidataGenres([of.item], o).then((m) => m.get(of.item!)).catch(() => undefined) : undefined,
    of.isbn && isSpanishIsbn(of.isbn) ? bneByIsbn(of.isbn, o).catch(() => null) : null,
  ])
  return genresFromSources({
    wikidata,
    bne: bne && bneTitleFits(bne.title, of.titles) ? bne.genres : undefined,
    openLibrary: of.subjects,
  })
}

/** Los libros vivos de la misma saga. */
const seriesBooks = async (series: string): Promise<Book[]> =>
  (await db.books.where('deleted').equals(0).toArray()).filter((b) => b.series && normalize(b.series) === normalize(series))

/** El género principal en el que coinciden al menos dos tomos (el más repetido). */
function seriesGenre(books: Book[]): GenreId | undefined {
  const count = new Map<GenreId, number>()
  for (const b of books) {
    const main = genresOf(b)[0]
    if (main) count.set(main, (count.get(main) ?? 0) + 1)
  }
  return GENRES.map((g) => g.id)
    .filter((id) => (count.get(id) ?? 0) >= 2)
    .sort((a, b) => count.get(b)! - count.get(a)!)[0]
}

/**
 * Los tomos en los que las fuentes no dieron nada heredan el principal de la saga. Se repasa la
 * saga entera al completar cada tomo: el que se completó antes que sus hermanos también lo recibe.
 */
async function inheritSeriesGenre(series: string): Promise<void> {
  const books = await seriesBooks(series)
  const id = seriesGenre(books)
  if (!id) return
  const empty = books.filter((b) => b.genres?.source === 'auto' && !b.genres.ids.length)
  if (empty.length) await db.books.bulkPut(empty.map((b) => automatic({ ...b, genres: { ids: [id], source: 'auto' as const }, updatedAt: stamp() })))
}

/**
 * «Volver a los automáticos»: busca los géneros de un libro y sustituye los puestos a mano. A
 * diferencia de completarlo, no toca nada más (título, páginas…). Usa las fuentes que respondan y, si
 * falta alguna, deja el libro pendiente para otro día. Lanza si no responde ninguna (sin conexión):
 * entonces no cambia nada. null si mientras tanto el libro o sus géneros cambiaron.
 */
export async function restoreAutoGenres(bookId: string, opts: FetchOptions = {}): Promise<Snapshot | null> {
  const book = await db.books.get(bookId)
  if (!book || book.deleted) return null
  const o = { persist: true, ...opts, background: true }
  const titles = [book.title, book.match?.sourceTitle ? splitTitle(book.match.sourceTitle).title : ''].filter(Boolean)
  const stored = book.workId ? await db.works.get(book.workId) : undefined
  const errors: unknown[] = []
  let asked = 0
  const source = <T>(ask: () => Promise<T>): Promise<T | undefined> => {
    asked++
    return ask().catch((e: unknown) => {
      errors.push(e)
      return undefined
    })
  }
  const olWork = book.workId ? await source(() => getWork(book.workId!, o)) : null
  const wdGenres = book.workId
    ? await source(async () => {
        let item = stored?.wikidataId
        if (!item) {
          const linked = (await wikidataForWorks([book.workId!], o)).get(book.workId!)
          item = linked?.item ?? (await wikidataForWork(book.workId!, titles, o, true))?.item
        }
        return item ? (await wikidataGenres([item], o)).get(item) : undefined
      })
    : undefined
  const bne = book.isbn && isSpanishIsbn(book.isbn) ? await source(() => bneByIsbn(book.isbn!, o)) : null
  if (asked && errors.length === asked) throw errors[0]
  const partial = errors.length > 0
  const fits = bne && bneTitleFits(bne.title, [...titles, stored?.title ?? '', stored?.titleEs ?? ''])
  const genres = autoGenresOf({ wikidata: wdGenres, bne: fits ? bne.genres : undefined, openLibrary: olWork?.subjects })
  if (partial) await saveTried({ [triedKey(book)]: Date.now() })
  return db.transaction('rw', db.books, db.readings, async () => {
    const current = await db.books.get(bookId)
    if (!current || current.deleted || current.workId !== book.workId || JSON.stringify(current.genres) !== JSON.stringify(book.genres)) return null
    if (!partial && !genres.ids.length && current.series) {
      const id = seriesGenre((await seriesBooks(current.series)).filter((b) => b.id !== bookId))
      if (id) genres.ids = [id]
    }
    if (!partial) return updateBook(bookId, { genres })
    return updateBook(bookId, { genres: genres.ids.length ? genres : undefined, enrichedAt: undefined })
  })
}

/** Completa un libro y lo guarda. Devuelve si cambió algo. */
export async function enrichBook(
  bookId: string,
  opts: FetchOptions = {},
  known?: Map<string, WikidataInfo | null>,
  knownGenres?: Map<string, string[]> | null,
): Promise<boolean> {
  const book = await db.books.get(bookId)
  if (!book || book.deleted) return false
  const { patch, wd, failed, partialGenres } = await enrichment(book, opts, known, knownGenres)
  // Aunque se haya añadido desde Buscar: la cola no lo vuelve a intentar hasta dentro de un día.
  if (partialGenres) await saveTried({ [triedKey(book)]: Date.now() })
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
    // Los puestos a mano (quizá mientras se preguntaba) no se tocan.
    // Ni unos parciales sustituyen a los que ya había.
    if (current.genres?.source === 'manual' || (partialGenres && current.genres?.ids.length)) delete patch.genres
    // Tampoco la saga escrita a mano mientras se preguntaba (va entera: nombre, número y origen).
    if (current.seriesSource === 'manual') {
      delete patch.series
      delete patch.seriesIndex
      delete patch.seriesSource
    }
    const fresh: Partial<Book> = {}
    // Lo escrito a mano (quizá mientras se preguntaba) no se toca.
    for (const [k, v] of Object.entries(withoutManual(current, patch)) as [keyof Book, unknown][]) {
      if (JSON.stringify(current[k]) !== JSON.stringify(v)) (fresh as Record<string, unknown>)[k] = v
    }
    // Nunca antes de las fechas de corte: con el reloj del dispositivo atrasado, el libro se volvería a
    // repasar en cada apertura de la app.
    const enrichedAt = Math.max(Date.now(), ENRICH_FIX + 1, AUTHORS_FIX + 1)
    const next = { ...current, ...fresh, enrichedAt: failed ? current.enrichedAt : enrichedAt, updatedAt: stamp() }
    await db.books.put(automatic(next))
    if (patch.genres && next.series) await inheritSeriesGenre(next.series)
    return Object.keys(fresh).length > 0
  })
}
