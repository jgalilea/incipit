/**
 * Los datos de la edición se funden enteros (fase 5): antes, dos dispositivos que completaban el mismo
 * libro podían acabar con las páginas de una edición y el título de otra.
 */
import { describe, expect, it, vi } from 'vitest'
import { automatic, byUser, withClocks } from './clocks'
import { mergeRecords, type SyncRecord } from './merge'
import { activate, device, linkWithKey, on, setupDevices, sync, TODAY, type Device } from './testing'

const match = vi.hoisted(() => ({ next: null as unknown }))
vi.mock('../catalog/match', () => ({ matchBook: vi.fn(async () => match.next) }))

setupDevices()

type Rec = SyncRecord & Record<string, unknown>
const GROUP = ['editionId', 'workId', 'coverId', 'title', 'authors', 'pages', 'publisher', 'year', 'isbn', 'language', 'originalYear', 'enrichedAt']
const T = 1_790_000_000_000

/** Las ediciones posibles: distintas en todo lo que puede diferir, y alguna sin datos. */
const EDITIONS: Record<string, unknown>[] = [
  { editionId: 'e1', coverId: 11, title: 'Duna', pages: 700, publisher: 'Debolsillo', year: 2005, isbn: '1' },
  { editionId: 'e2', coverId: 22, title: 'Dune', pages: undefined, publisher: 'Acervo', year: 1975, isbn: undefined },
  { editionId: 'e3', coverId: undefined, title: 'Duna (bolsillo)', pages: 850, publisher: undefined, year: undefined, isbn: '3' },
]
const picture = (r: Record<string, unknown>, fields = GROUP) => JSON.stringify(fields.map((f) => r[f] ?? null))

/** Un libro importado: lo que venía al darlo de alta tiene la hora del alta. */
const imported = (extra: Record<string, unknown> = {}) =>
  withClocks(undefined, { id: 'b', updatedAt: T, addedAt: '2026-01-01', title: 'Dune', authors: ['F. H.'], pages: 600, isbn: '0', originalYear: 1965, language: 'es', ...extra } as Rec) as Rec

const write = (r: Rec, patch: Record<string, unknown>) => withClocks(r, automatic({ ...r, ...patch, updatedAt: T + 5000 }) as Rec) as Rec
const emparejar = (r: Rec, e: number, extra: Record<string, unknown> = {}) => write(r, { ...EDITIONS[e], workId: 'w', ...extra })

/** Lo mismo que guardarlo y recibirlo: por JSON y sin pendientes. */
const travel = (r: Rec): Rec => JSON.parse(JSON.stringify({ ...r, dirty: undefined }))
const merge = (a: Rec, b: Rec) => mergeRecords(travel(a), travel(b)) as Rec

describe('el reloj de la edición', () => {
  it('lo comparten los datos que nadie ha decidido, con la fracción de su contenido', () => {
    const next = emparejar(imported(), 0)
    const shared = next.clocks!.editionId!
    expect(shared % 1).toBeGreaterThan(0)
    for (const f of GROUP) expect(next.clocks![f], f).toBe(shared)
    expect(Number.isInteger(next.updatedAt)).toBe(true)
    expect(next.updatedAt).toBeGreaterThanOrEqual(shared)
    expect(travel(next).clocks).toEqual(next.clocks)
    // Las sumas salen de la parte entera: no se acumulan fracciones. Completar la misma suma uno.
    expect(Math.floor(write(next, { pages: 1 }).clocks!.editionId!)).toBe(Math.floor(shared) + 1)
    // Cambiar de edición, dieciséis; caben sesenta cambios sin dejar de ir juntos.
    let r = next
    for (let i = 1; i <= 60; i++) r = emparejar(r, i % 3)
    expect(Math.floor(r.clocks!.editionId!)).toBe(Math.floor(shared) + 60 * 16)
    for (const f of GROUP) expect(r.clocks![f], f).toBe(r.clocks!.editionId)
  })

  it('dos ediciones distintas, escritas las mismas veces o no: gana una entera, en los dos órdenes', () => {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const x = emparejar(imported(), a)
      const y = emparejar(imported(), b)
      const z = merge(x, y)
      expect([picture(x), picture(y)]).toContain(picture(z))
      expect(picture(merge(y, x))).toBe(picture(z))
      // La que se escribió más veces (emparejar y completar) gana.
      const more = write(x, { pages: 999, enrichedAt: T + 9000 })
      expect(picture(merge(more, y))).toBe(picture(more))
    }
  })

  it('lo escrito a mano no entra ni pierde, aunque se escribiera antes', () => {
    const base = imported()
    const typed = withClocks(base, byUser({ ...base, pages: 123, manualPages: true as const, updatedAt: T + 2000 }, ['pages', 'manualPages']) as Rec) as Rec
    let other = emparejar(base, 0)
    for (let i = 0; i < 5; i++) other = emparejar(other, i % 3)
    for (const z of [merge(typed, other), merge(other, typed)]) {
      expect(z).toMatchObject({ pages: 123, manualPages: true, editionId: 'e2' })
    }
    // El que lo escribió, al completar después, tampoco lo mete en el grupo.
    expect(emparejar(typed, 2, { pages: 123 }).clocks!.pages).toBe(typed.clocks!.pages)
    // El idioma cambiado a mano (sin marca) tampoco.
    const english = withClocks(base, { ...base, language: 'original', updatedAt: T + 2000 } as Rec) as Rec
    expect(merge(english, other).language).toBe('original')
    expect(emparejar(english, 0).clocks!.language).toBe(english.clocks!.language)
  })

  it('una edición nueva gana a la anterior completada hasta 15 veces; cambiar solo de obra también cuenta', () => {
    const base = emparejar(imported(), 0)
    let completed = base
    for (let i = 1; i <= 15; i++) completed = write(completed, { enrichedAt: T + i })
    for (const other of [emparejar(base, 1), write(base, { workId: 'otra', title: 'Otra obra' })]) {
      expect(picture(merge(completed, other))).toBe(picture(other))
      expect(picture(merge(other, completed))).toBe(picture(other))
    }
  })

  it('la edición que pone la app al añadir va junta, tarde lo que tarde; la que decide el usuario, nunca', () => {
    const added = imported()
    for (const after of [10, 5000]) {
      // Buscar escribe la edición principal como automática (src/catalog/search.ts).
      const app = write(withClocks(added, automatic({ ...added, ...EDITIONS[0], workId: 'w', updatedAt: T + after }) as Rec) as Rec, { enrichedAt: T })
      expect(app.clocks!.editionId).toBe(app.clocks!.enrichedAt)
      const user = write(withClocks(added, { ...added, ...EDITIONS[0], workId: 'w', updatedAt: T + after } as Rec) as Rec, { enrichedAt: T })
      expect(user.clocks!.editionId).toBeGreaterThanOrEqual(T + 2000)
      expect(user.clocks!.enrichedAt).not.toBe(user.clocks!.editionId)
    }
  })

  it('un intento fallido, los géneros o la saga no mueven el grupo; sin edición o con ella fijada, tampoco', () => {
    const matched = emparejar(imported(), 0)
    for (const patch of [{ match: { state: 'error' } }, { genres: { ids: ['scifi'], source: 'auto' } }, { series: 'Dune', seriesIndex: '1' }]) {
      expect(write(matched, patch).clocks!.editionId).toBe(matched.clocks!.editionId)
    }
    expect(write(imported(), { enrichedAt: T }).clocks!.title).toBe(T)
    const pinned = imported({ editionId: 'e1', editionPinned: true })
    expect(write(pinned, { pages: 1 }).clocks).toMatchObject({ editionId: T, title: T, pages: T + 1 })
  })

  it('un dispositivo con la versión anterior (contadores enteros) pierde ante el grupo, sin mezclar', () => {
    const base = imported()
    const old = travel(emparejar(base, 0))
    for (const k of Object.keys(old.clocks!)) old.clocks![k] = Math.floor(old.clocks![k]!)
    old.clocks!.editionId = old.clocks!.coverId = old.clocks!.workId = 1
    const now = emparejar(base, 1)
    expect(picture(merge(old, now))).toBe(picture(now))
  })

  it('al azar: quien cambia de edición gana a los que solo completan la anterior, en cualquier orden', () => {
    let seed = 11
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let run = 0; run < 300; run++) {
      const from = random(3)
      const base = emparejar(imported(), from)
      const devices = [base, base, base]
      const who = random(3)
      devices[who] = emparejar(base, (from + 1 + random(2)) % 3)
      const rematched = devices[who]!
      // Los otros dos completan la anterior, hasta 5 veces cada uno, fundiéndose a ratos entre sí.
      const others = [0, 1, 2].filter((i) => i !== who)
      for (const d of others)
        for (let i = random(6); i > 0; i--) {
          devices[d] = write(devices[d]!, { pages: 100 + random(900), enrichedAt: T + i })
          if (!random(4)) devices[d] = merge(devices[d]!, devices[others[random(2)]!]!)
        }
      const order = [0, 1, 2].sort(() => random(3) - 1)
      let server = devices[order[0]!]!
      for (const i of order) server = merge(server, devices[i]!)
      expect(picture(server), `vuelta ${run}`).toBe(picture(rematched))
      for (const d of devices) expect(picture(merge(d, server))).toBe(picture(rematched))
    }
  })

  it('al azar, con tres dispositivos: todos iguales, con una edición entera y lo del usuario intacto', () => {
    let seed = 7
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    for (let run = 0; run < 400; run++) {
      const base = imported()
      const devices = [base, base, base]
      const written = new Set<string>()
      let typed: number | undefined
      let at = T + 10_000
      for (let step = 0; step < 12; step++) {
        const d = random(3)
        const op = random(6)
        if (op < 2) devices[d] = merge(devices[d]!, devices[random(3)]!)
        else if (op === 2 && run % 2) {
          // El usuario escribe las páginas (cada vez más tarde).
          typed = 1000 + step
          at += 10_000
          devices[d] = withClocks(devices[d], byUser({ ...devices[d]!, pages: typed, manualPages: true as const, updatedAt: at }, ['pages', 'manualPages']) as Rec) as Rec
        } else {
          const { pages, ...edition } = EDITIONS[random(3)]!
          // Lo automático respeta las páginas escritas a mano.
          devices[d] = write(devices[d]!, { ...edition, workId: 'w', ...(devices[d]!.manualPages ? {} : { pages }) })
          written.add(picture({ ...base, ...edition, workId: 'w' }, GROUP.filter((f) => f !== 'pages')) + '|' + String(pages ?? null))
        }
      }
      // Se sincronizan en cualquier orden.
      const order = [0, 1, 2].sort(() => random(3) - 1)
      let server = devices[order[0]!]!
      for (const i of order) server = merge(server, devices[i]!)
      const results = devices.map((d) => merge(d, server))
      expect(results.map(travel)).toEqual([results[0], results[0], results[0]].map((r) => travel(r!)))
      const final = results[0]!
      if (typed) expect(final.manualPages).toBe(true)
      if (typed) expect([...Array(12).keys()].map((s) => 1000 + s)).toContain(final.pages)
      if (typed) expect(final.pages).toBe(typed)
      if (!written.size) continue
      const whole = picture(final, GROUP.filter((f) => f !== 'pages'))
      const matches = [...written].filter((w) => w.startsWith(whole + '|'))
      expect(matches.length, `vuelta ${run}`).toBeGreaterThan(0)
      if (!typed) expect(matches, `vuelta ${run}`).toContain(`${whole}|${String(final.pages ?? null)}`)
    }
  })
})

describe('dos dispositivos que emparejan el mismo libro sin sincronizar', () => {
  const found = (key: string, title: string, pages: number | undefined, publisher: string) => ({
    found: true,
    workId: 'OL1W',
    work: { key: '/works/OL1W', title: 'Dune' },
    authors: ['Frank Herbert'],
    main: { edition: { key: `/books/${key}`, title, number_of_pages: pages, publishers: [publisher] }, score: 1, flags: [] },
    confidence: 'high',
    via: 'isbn',
    fellBackToOriginal: false,
  })
  const get = async (d: Device, id: string) => (await d.db.books.get(id))!
  const data = (b: object) => picture(b as Record<string, unknown>)

  for (const first of ['movil', 'tableta'] as const) {
    it(`acaban con una edición entera y lo escrito a mano (sube antes: ${first})`, async () => {
      const movil = await device('movil')
      const { id } = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], pages: 500, source: 'goodreads', match: { state: 'pending' } }, 'toRead', TODAY)
      const key = await activate(movil)
      const tableta = await device('tableta')
      await linkWithKey(tableta, key)
      for (const [d, m] of [[movil, found('OL1M', 'Duna', 700, 'Debolsillo')], [tableta, found('OL2M', 'Dune (Nova)', undefined, 'Nova')]] as const) {
        match.next = m
        await on(d, async () => d.queue.processBook(await get(d, id)))
      }
      await tableta.repo.updateBook(id, { isbn: '9788497596824', manualIsbn: true })
      const sides = [await get(movil, id), await get(tableta, id)].map((b) => data({ ...b, isbn: '9788497596824' }))
      const order = first === 'movil' ? [movil, tableta] : [tableta, movil]
      for (const d of [...order, ...order]) await sync(d)
      const result = await get(movil, id)
      expect(await get(tableta, id)).toEqual(result)
      expect(sides).toContain(data(result))
      expect(result).toMatchObject({ isbn: '9788497596824', manualIsbn: true })
    })
  }

  it('el intento fallido de uno junto a la edición del otro se queda como emparejado', async () => {
    const movil = await device('movil')
    const { id } = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'goodreads', match: { state: 'pending' } }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    // La tableta falla tres veces; el móvil encuentra la obra.
    for (let i = 1; i <= 3; i++) {
      const b = await get(tableta, id)
      await tableta.db.books.put({ ...b, match: { state: i < 3 ? 'pending' : 'error', attempts: i }, updatedAt: b.updatedAt + 1, __auto: true } as never)
    }
    match.next = found('OL1M', 'Duna', 700, 'Debolsillo')
    await on(movil, async () => movil.queue.processBook(await get(movil, id)))
    for (const d of [movil, tableta, movil, tableta]) await sync(d)
    expect(await get(movil, id)).toMatchObject({ editionId: 'OL1M', match: { state: 'matched' } })
    expect(await get(tableta, id)).toEqual(await get(movil, id))
  })
})
