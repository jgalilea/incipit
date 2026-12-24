import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canonical, mergeRecords, type SyncRecord } from '../src/sync/merge'
import { LIMITS, type WireRecord } from '../src/sync/protocol'
import { dropTies } from './sync'
import type { FakeD1 } from './test/d1'
import { book, Device, makeEnv } from './test/helpers'

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ success: true, hostname: 'incipit.test' }))
})
afterEach(() => vi.restoreAllMocks())

/** Una cuenta con dos dispositivos (móvil y portátil). */
async function twoDevices(): Promise<{ db: FakeD1; phone: Device; laptop: Device }> {
  const { env, db } = makeEnv()
  const phone = new Device(env, 'iPhone · Safari')
  const key = await phone.createAccount()
  const laptop = new Device(env, 'Mac · Firefox')
  await laptop.loginWithKey(key)
  return { db, phone, laptop }
}

const byId = (changes: WireRecord[]): Record<string, SyncRecord> => Object.fromEntries(changes.map((c) => [`${c.kind}:${c.id}`, c.data]))

describe('sincronizar', () => {
  it('sube, guarda en JSON canónico y otro dispositivo lo baja', async () => {
    const { db, phone, laptop } = await twoDevices()
    const r = await phone.sync(0, [book('b1', { title: 'Nada', authors: ['Carmen Laforet'] }, 1000)])
    expect(r.status).toBe(200)
    // El eco no vuelve, pero el cursor avanza.
    expect(r.body).toEqual({ cursor: 1, changes: [], more: false })
    const [row] = db.rows<{ kind: string; id: string; seq: number; data: string }>('SELECT kind, id, seq, data FROM records')
    expect(row).toMatchObject({ kind: 'book', id: 'b1', seq: 1 })
    expect(row!.data).toBe(canonical(JSON.parse(row!.data) as SyncRecord))
    const pulled = await laptop.sync(0)
    expect(pulled.body.cursor).toBe(1)
    expect(pulled.body.more).toBe(false)
    expect(pulled.body.changes).toEqual([
      { kind: 'book', id: 'b1', data: { id: 'b1', title: 'Nada', authors: ['Carmen Laforet'], clocks: { title: 1000, authors: 1000 }, updatedAt: 1000 } },
    ])
    // Con el cursor al día, nada nuevo.
    expect((await laptop.sync(1)).body).toEqual({ cursor: 1, changes: [], more: false })
  })

  it('cambios en campos distintos del mismo libro desde dos dispositivos: se conservan los dos', async () => {
    const { phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'Nada', note: '', rating: 0 }, 1000)])
    const base = (await laptop.sync(0)).body
    // Cada uno cambia un campo sin saber del otro.
    const fromPhone = book('b1', { title: 'Nada', note: 'Releer en verano', rating: 0 }, 1000, { note: 2000 })
    const fromLaptop = book('b1', { title: 'Nada', note: '', rating: 4 }, 1000, { rating: 3000 })
    const p = await phone.sync(base.cursor, [fromPhone])
    expect(p.body.changes).toEqual([])
    const l = await laptop.sync(base.cursor, [fromLaptop])
    // Al portátil le vuelve el fundido (tiene la nota del móvil).
    expect(byId(l.body.changes)['book:b1']).toMatchObject({ note: 'Releer en verano', rating: 4, clocks: { title: 1000, note: 2000, rating: 3000 }, updatedAt: 3000 })
    // Y el móvil lo recibe en su siguiente sincronización.
    const p2 = await phone.sync(p.body.cursor)
    expect(byId(p2.body.changes)['book:b1']).toMatchObject({ note: 'Releer en verano', rating: 4 })
  })

  it('el eco no vuelve: lo que acaba de mandar este dispositivo se quita de la bajada', async () => {
    const { phone, laptop } = await twoDevices()
    await laptop.sync(0, [book('b0', { title: 'De otro' }, 500)])
    const r = await phone.sync(0, [book('b1', { title: 'A' }, 1000), book('b2', { title: 'B' }, 1000)])
    // Baja lo del otro dispositivo, no lo suyo; el cursor llega hasta lo último (aunque se haya quitado).
    expect(r.body.changes.map((c) => c.id)).toEqual(['b0'])
    expect(r.body.cursor).toBe(3)
    // Reenviar lo mismo no escribe ni devuelve nada.
    const again = await phone.sync(3, [book('b1', { title: 'A' }, 1000)])
    expect(again.body).toEqual({ cursor: 3, changes: [], more: false })
  })

  it('lo que llega más viejo que lo guardado no escribe y vuelve la versión del servidor', async () => {
    const { db, phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'Nada', note: 'nueva' }, 5000)])
    const cursor = (await laptop.sync(0)).body.cursor
    // El portátil manda una versión vieja (p. ej., un cambio hecho sin conexión hace días).
    const r = await laptop.sync(cursor, [book('b1', { title: 'Nada', note: 'vieja' }, 1000)])
    expect(byId(r.body.changes)['book:b1']).toMatchObject({ note: 'nueva' })
    expect(db.rows<{ seq: number }>('SELECT seq FROM records')[0]!.seq).toBe(1)
    expect(r.body.cursor).toBe(cursor)
  })

  it('borrados: borrar en uno y cambiar la nota en otro deja el libro borrado (y con la nota)', async () => {
    const { phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'Nada', note: '' }, 1000)])
    const c = (await laptop.sync(0)).body.cursor
    await phone.sync(c, [book('b1', { title: 'Nada', note: '', deleted: true }, 1000, { deleted: 2000 })])
    const r = await laptop.sync(c, [book('b1', { title: 'Nada', note: 'Me gustó' }, 1000, { note: 3000 })])
    expect(byId(r.body.changes)['book:b1']).toMatchObject({ deleted: true, note: 'Me gustó' })
    // Deshacer el borrado es otro cambio, más nuevo.
    const undo = await phone.sync(r.body.cursor, [book('b1', { title: 'Nada', note: 'Me gustó', deleted: false }, 1000, { deleted: 4000, note: 3000 })])
    expect(undo.status).toBe(200)
    const last = await laptop.sync(r.body.cursor)
    expect(byId(last.body.changes)['book:b1']).toMatchObject({ deleted: false, note: 'Me gustó' })
  })

  it('un campo que se quita viaja como un cambio (conserva su reloj)', async () => {
    const { phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'Nada', note: 'algo' }, 1000)])
    const c = (await laptop.sync(0)).body.cursor
    const removed: WireRecord = { kind: 'book', id: 'b1', data: { id: 'b1', title: 'Nada', updatedAt: 2000, clocks: { title: 1000, note: 2000 } } }
    await phone.sync(c, [removed])
    const r = await laptop.sync(c)
    const got = byId(r.body.changes)['book:b1']!
    expect('note' in got).toBe(false)
    expect(got.clocks).toEqual({ title: 1000, note: 2000 })
  })

  it('paginación: como mucho 500 por bajada, con `more`, y el cursor recorre todo', async () => {
    const { phone, laptop } = await twoDevices()
    for (let p = 0; p < 6; p++) {
      const batch = Array.from({ length: 100 }, (_, i) => book(`b${p * 100 + i}`, { title: `Libro ${p * 100 + i}` }, 1000))
      expect((await phone.sync(0, batch)).status).toBe(200)
    }
    const first = await laptop.sync(0)
    expect(first.body.changes).toHaveLength(LIMITS.pullBatch)
    expect(first.body.more).toBe(true)
    expect(first.body.cursor).toBe(500)
    const second = await laptop.sync(first.body.cursor)
    expect(second.body.changes).toHaveLength(100)
    expect(second.body.more).toBe(false)
    expect(second.body.cursor).toBe(600)
    const ids = new Set([...first.body.changes, ...second.body.changes].map((c) => c.id))
    expect(ids.size).toBe(600)
  })

  it('lo fundido vuelve aunque no quepa en la página, y la página deja sitio', async () => {
    const { phone, laptop } = await twoDevices()
    await phone.sync(0, [book('x', { title: 'X', note: 'del móvil' }, 1000, { note: 9000 })])
    for (let p = 0; p < 6; p++) {
      await phone.sync(0, Array.from({ length: 100 }, (_, i) => book(`b${p * 100 + i}`, { title: 't' }, 1000)))
    }
    // El portátil, desde cero, manda «x» con otro campo cambiado: el fundido vuelve ya, en la primera página.
    const r = await laptop.sync(0, [book('x', { title: 'X (2.ª ed.)', note: '' }, 1000, { title: 5000 })])
    expect(r.body.changes.length).toBeLessThanOrEqual(LIMITS.pullBatch)
    expect(r.body.more).toBe(true)
    const x = r.body.changes.filter((c) => c.id === 'x')
    expect(x).toHaveLength(1)
    expect(x[0]!.data).toMatchObject({ title: 'X (2.ª ed.)', note: 'del móvil' })
  })

  it('un mismo registro repetido en la subida se funde antes de guardarlo', async () => {
    const { phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'A', note: '' }, 1000, { title: 2000 }), book('b1', { title: 'B', note: 'n' }, 1000, { note: 3000 })])
    const r = await laptop.sync(0)
    expect(r.body.changes).toHaveLength(1)
    expect(r.body.changes[0]!.data).toMatchObject({ title: 'A', note: 'n' })
  })

  it('lo que guarda no lleva `dirty` (es de cada dispositivo)', async () => {
    const { db, phone, laptop } = await twoDevices()
    await phone.sync(0, [{ kind: 'reading', id: 'r1', data: { id: 'r1', bookId: 'b1', dirty: 1, updatedAt: 50, clocks: { bookId: 50 } } }])
    const text = db.rows<{ data: string }>('SELECT data FROM records')[0]!.data
    expect(text).toBe('{"bookId":"b1","clocks":{"bookId":50},"id":"r1","updatedAt":50}')
    // Y su eco tampoco vuelve (lo mandado, sin `dirty`, es lo guardado).
    const again = await phone.sync(0, [{ kind: 'reading', id: 'r1', data: { id: 'r1', bookId: 'b1', dirty: 1, updatedAt: 50, clocks: { bookId: 50 } } }])
    expect(again.body.changes).toEqual([])
    expect((await laptop.sync(0)).body.changes[0]!.data).not.toHaveProperty('dirty')
  })

  it('un cursor por delante del contador (otra cuenta, base vaciada) baja todo desde el principio', async () => {
    const { phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'A' }, 1000)])
    const r = await laptop.sync(999)
    expect(r.body.changes.map((c) => c.id)).toEqual(['b1'])
    expect(r.body.cursor).toBe(1)
  })

  it('aislamiento: un usuario nunca ve ni pisa los registros de otro', async () => {
    const { env, db } = makeEnv()
    const alice = new Device(env)
    await alice.createAccount()
    const bob = new Device(env)
    await bob.createAccount()
    await alice.sync(0, [book('b1', { title: 'De Alice', note: 'privada' }, 1000)])
    // Bob usa el mismo id y relojes más nuevos.
    const r = await bob.sync(0, [book('b1', { title: 'De Bob' }, 9000)])
    expect(r.body.changes).toEqual([])
    expect((await bob.sync(0)).body.changes.map((c) => c.data.title)).toEqual(['De Bob'])
    const a = await alice.sync(0)
    expect(a.body.changes.map((c) => c.data)).toEqual([expect.objectContaining({ title: 'De Alice', note: 'privada' })])
    // Cada uno con su contador.
    expect(db.rows<{ seq: number }>('SELECT seq FROM users ORDER BY seq')).toEqual([{ seq: 1 }, { seq: 1 }])
    expect(db.rows('SELECT * FROM records')).toHaveLength(2)
  })

  it('sin sesión: 401', async () => {
    const { env } = makeEnv()
    expect(await new Device(env).sync(0, [])).toMatchObject({ status: 401, body: { error: 'unauthorized' } })
  })
})

/** users.bytes de cada cuenta tiene que ser exactamente lo que ocupan sus registros. */
function expectBytesExact(db: FakeD1): void {
  const rows = db.rows<{ id: string; bytes: number; real: number }>(
    `SELECT u.id, u.bytes, (SELECT COALESCE(SUM(length(data)), 0) FROM records r WHERE r.user_id = u.id) AS real FROM users u`,
  )
  for (const r of rows) expect(r.bytes, `cuenta ${r.id}`).toBe(r.real)
}

describe('cuota de bytes (users.bytes con triggers)', () => {
  it('el contador cuadra tras insertar, actualizar, fundir, pisarse y borrar la cuenta', async () => {
    const { env, db } = makeEnv()
    const phone = new Device(env)
    const key = await phone.createAccount()
    const laptop = new Device(env)
    await laptop.loginWithKey(key)
    const other = new Device(env)
    await other.createAccount()
    expectBytesExact(db)
    // Insertar (con «é», que en SQLite es un carácter).
    await phone.sync(0, [book('b1', { title: 'Nada', note: 'é'.repeat(100) }, 1000), book('b2', { title: 'Dune' }, 1000)])
    await other.sync(0, [book('b1', { title: 'Otra cuenta' }, 1000)])
    expectBytesExact(db)
    // Actualizar y fundir cambios de dos dispositivos.
    await phone.sync(2, [book('b1', { title: 'Nada', note: '' }, 1000, { note: 2000 })])
    await laptop.sync(0, [book('b1', { title: 'Nada', note: 'é'.repeat(100), rating: 8 }, 1000, { rating: 3000 })])
    expectBytesExact(db)
    // Una escritura que se pisa y se repite.
    let raced = false
    db.beforeBatch = async (statements) => {
      if (raced || !statements[0]!.sql.startsWith('UPDATE users SET seq')) return
      raced = true
      await laptop.sync(0, [book('b2', { title: 'Dune', note: 'portátil' }, 1000, { note: 4000 })])
    }
    await phone.sync(0, [book('b2', { title: 'Dune (ed. ampliada)' }, 1000, { title: 5000 })])
    db.beforeBatch = undefined
    expect(raced).toBe(true)
    expectBytesExact(db)
    const before = db.rows<{ bytes: number }>('SELECT bytes FROM users ORDER BY bytes').map((u) => u.bytes)
    expect(before.every((b) => b > 0)).toBe(true)
    // Borrar la cuenta: su fila desaparece y la otra cuenta no cambia.
    await phone.request('DELETE', '/api/account')
    expect(db.rows('SELECT * FROM users')).toHaveLength(1)
    expectBytesExact(db)
  })

  it('salta si lo guardado más lo que crece este lote pasa de 20 MB; encoger siempre se puede', async () => {
    const { db, phone } = await twoDevices()
    await phone.sync(0, [book('b0', { title: 'Un título algo largo', note: '' }, 1000)])
    const uid = db.rows<{ id: string }>('SELECT id FROM users')[0]!.id
    // Un registro enorme metido a mano: los triggers suben users.bytes solos.
    db.sqlite
      .prepare('INSERT INTO records (user_id, kind, id, seq, data) VALUES (?, ?, ?, ?, ?)')
      .run(uid, 'reading', 'enorme', 1000, 'x'.repeat(LIMITS.bytesPerUser - 5_000))
    db.sqlite.exec('UPDATE users SET seq = 1000')
    expectBytesExact(db)
    const used = db.rows<{ bytes: number }>('SELECT bytes FROM users')[0]!.bytes
    expect(LIMITS.bytesPerUser - used).toBeLessThan(5_000)

    // Un registro nuevo que no cabe: 403 y no se escribe nada (tampoco los que sí cabrían).
    const r = await phone.sync(1000, [book('pequeño', { t: 1 }, 1), book('grande', { note: 'a'.repeat(6_000) }, 1)])
    expect(r).toMatchObject({ status: 403, body: { error: 'quota' } })
    expect(db.rows("SELECT id FROM records WHERE id IN ('pequeño', 'grande')")).toEqual([])
    // Hacer crecer uno que ya existe, tampoco.
    expect(await phone.sync(1000, [book('b0', { title: 'Un título algo largo', note: 'b'.repeat(6_000) }, 1000, { note: 2000 })])).toMatchObject({
      status: 403,
      body: { error: 'quota' },
    })
    // Lo que cabe, sí.
    expect((await phone.sync(1000, [book('pequeño', { t: 1 }, 1)])).status).toBe(200)
    // Aunque la cuenta ya pase de la cuota, encoger un registro se puede.
    db.sqlite.prepare(`UPDATE records SET data = data || ? WHERE id = 'enorme'`).run('y'.repeat(10_000))
    expect(db.rows<{ bytes: number }>('SELECT bytes FROM users')[0]!.bytes).toBeGreaterThan(LIMITS.bytesPerUser)
    expect((await phone.sync(1001, [book('b0', { title: 'Corto', note: '' }, 1000, { title: 3000 })])).status).toBe(200)
    expectBytesExact(db)
  })
})

describe('condición de carrera', () => {
  it('si otro dispositivo escribe entre la lectura y el batch, se vuelve a fundir y no se pierde nada', async () => {
    const { db, phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'Nada', note: '', rating: 0 }, 1000), book('b2', { title: 'Dune' }, 1000)])
    const c = (await laptop.sync(0)).body.cursor
    let raced = 0
    db.beforeBatch = async (statements) => {
      if (!statements[0]!.sql.startsWith('UPDATE users SET seq')) return
      // Solo la primera vez: el portátil escribe la nota justo antes del batch del móvil.
      db.beforeBatch = undefined
      raced++
      const r = await laptop.sync(c, [book('b1', { title: 'Nada', note: 'del portátil', rating: 0 }, 1000, { note: 2000 })])
      expect(r.status).toBe(200)
    }
    const r = await phone.sync(c, [book('b1', { title: 'Nada', note: '', rating: 5 }, 1000, { rating: 3000 }), book('b2', { title: 'Dune', note: 'x' }, 1000, { note: 3000 })])
    expect(raced).toBe(1)
    expect(r.status).toBe(200)
    // El móvil recibe el fundido de b1 (con la nota del portátil); b2 es su eco.
    expect(byId(r.body.changes)['book:b1']).toMatchObject({ note: 'del portátil', rating: 5 })
    expect(byId(r.body.changes)['book:b2']).toBeUndefined()
    const stored = Object.fromEntries(db.rows<{ id: string; data: string; seq: number }>('SELECT id, data, seq FROM records').map((x) => [x.id, x]))
    expect(JSON.parse(stored.b1!.data)).toMatchObject({ note: 'del portátil', rating: 5, clocks: { note: 2000, rating: 3000 } })
    expect(JSON.parse(stored.b2!.data)).toMatchObject({ note: 'x' })
    // Los seq siguen siendo únicos y el contador es el mayor.
    const [{ seq }] = db.rows<{ seq: number }>('SELECT seq FROM users') as [{ seq: number }]
    expect(Math.max(stored.b1!.seq, stored.b2!.seq)).toBeLessThanOrEqual(seq)
    // Y el portátil acaba con lo mismo.
    const l = await laptop.sync(c)
    expect(byId(l.body.changes)['book:b1']).toMatchObject({ note: 'del portátil', rating: 5 })
  })

  it('un registro nuevo creado a la vez por otro dispositivo también se funde', async () => {
    const { db, phone, laptop } = await twoDevices()
    db.beforeBatch = async (statements) => {
      if (!statements[0]!.sql.startsWith('UPDATE users SET seq')) return
      db.beforeBatch = undefined
      await laptop.sync(0, [book('s1', { title: 'Solaris', note: 'portátil' }, 1000, { note: 2000 })])
    }
    const r = await phone.sync(0, [book('s1', { title: 'Solaris', rating: 3 }, 1000, { rating: 3000 })])
    expect(r.status).toBe(200)
    const data = JSON.parse(db.rows<{ data: string }>('SELECT data FROM records')[0]!.data) as SyncRecord
    expect(data).toMatchObject({ title: 'Solaris', note: 'portátil', rating: 3 })
  })

  it('si otro dispositivo pisa siempre el mismo registro, tras 3 reintentos responde 500 y el cliente reintenta', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { db, phone, laptop } = await twoDevices()
    await phone.sync(0, [book('b1', { title: 'Nada' }, 1000)])
    let n = 0
    db.beforeBatch = async (statements) => {
      if (!statements[0]!.sql.startsWith('UPDATE users SET seq')) return
      const hook = db.beforeBatch
      db.beforeBatch = undefined
      n++
      await laptop.sync(0, [book('b1', { title: 'Nada', note: `v${n}` }, 1000, { note: 2000 + n })])
      db.beforeBatch = hook
    }
    const r = await phone.sync(0, [book('b1', { title: 'Nada', rating: 1 }, 1000, { rating: 9000 })])
    db.beforeBatch = undefined
    expect(r).toMatchObject({ status: 500, body: { error: 'server' } })
    expect(n).toBe(4)
    // Reintentarlo después funciona y no se pierde nada.
    const again = await phone.sync(0, [book('b1', { title: 'Nada', rating: 1 }, 1000, { rating: 9000 })])
    expect(again.status).toBe(200)
    expect(byId(again.body.changes)['book:b1']).toMatchObject({ note: 'v4', rating: 1 })
  })
})

describe('validación y límites', () => {
  const valid = (): WireRecord => book('b1', { title: 'x' }, 1)

  it.each([
    ['cursor negativo', { cursor: -1, changes: [] }],
    ['cursor no entero', { cursor: 1.5, changes: [] }],
    ['sin changes', { cursor: 0 }],
    ['kind desconocido', { cursor: 0, changes: [{ ...valid(), kind: 'work' }] }],
    ['id vacío', { cursor: 0, changes: [{ kind: 'book', id: '', data: { id: '', updatedAt: 1, clocks: {} } }] }],
    ['id demasiado largo', { cursor: 0, changes: [{ kind: 'book', id: 'x'.repeat(65), data: { id: 'x'.repeat(65), updatedAt: 1, clocks: {} } }] }],
    ['data.id distinto', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: { id: 'b2', updatedAt: 1, clocks: {} } }] }],
    ['data no es un objeto', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: [] }] }],
    ['sin updatedAt', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: { id: 'b1', clocks: {} } }] }],
    ['updatedAt de texto', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: { id: 'b1', updatedAt: '1', clocks: {} } }] }],
    ['sin clocks', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: { id: 'b1', updatedAt: 1 } }] }],
    ['clocks con texto', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: { id: 'b1', updatedAt: 1, clocks: { title: 'ayer' } } }] }],
    ['clocks lista', { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: { id: 'b1', updatedAt: 1, clocks: [1] } }] }],
    ['__proto__ como campo', { cursor: 0, raw: '{"cursor":0,"changes":[{"kind":"book","id":"b1","data":{"id":"b1","updatedAt":1,"clocks":{},"__proto__":{"x":1}}}]}' }],
  ])('400 badRequest: %s', async (_name, body) => {
    const { phone } = await twoDevices()
    const r = 'raw' in body ? await phone.request('POST', '/api/sync', undefined, { raw: body.raw as string }) : await phone.request('POST', '/api/sync', body)
    expect(r).toMatchObject({ status: 400, body: { error: 'badRequest' } })
  })

  it('más de LIMITS.pushBatch (150) registros por subida o un registro de más de 64 KB: 413', async () => {
    const { db, phone } = await twoDevices()
    const many = Array.from({ length: LIMITS.pushBatch + 1 }, (_, i) => book(`b${i}`, { t: 1 }, 1))
    expect(await phone.sync(0, many)).toMatchObject({ status: 413, body: { error: 'tooLarge' } })
    // 64 KB contados en bytes de UTF-8: 22.000 «é» son 44.000 bytes; 33.000, 66.000.
    expect((await phone.sync(0, [book('ok', { note: 'é'.repeat(22_000) }, 1)])).status).toBe(200)
    expect(await phone.sync(0, [book('big', { note: 'é'.repeat(33_000) }, 1)])).toMatchObject({ status: 413, body: { error: 'tooLarge' } })
    expect(db.rows('SELECT id FROM records')).toEqual([{ id: 'ok' }])
  })

  it('cuota: 20.000 registros por cuenta (actualizar los que ya hay sí se puede)', async () => {
    const { db, phone } = await twoDevices()
    await phone.sync(0, [book('b0', { title: 'primero' }, 1)])
    const uid = db.rows<{ id: string }>('SELECT id FROM users')[0]!.id
    // Rellena hasta 19.999 directamente en la base.
    db.sqlite.exec(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ${LIMITS.recordsPerUser - 2})
      INSERT INTO records (user_id, kind, id, seq, data) SELECT '${uid}', 'reading', 'r' || i, 1000 + i, '{}' FROM n`)
    db.sqlite.exec(`UPDATE users SET seq = 100000`)
    expect(db.rows<{ n: number }>('SELECT COUNT(*) AS n FROM records')[0]!.n).toBe(LIMITS.recordsPerUser - 1)
    const two = [book('n1', { t: 1 }, 1), book('n2', { t: 1 }, 1)]
    expect(await phone.sync(0, two)).toMatchObject({ status: 403, body: { error: 'quota' } })
    expect((await phone.sync(100000, [book('n1', { t: 1 }, 1)])).status).toBe(200)
    expect(await phone.sync(100001, [book('n2', { t: 1 }, 1)])).toMatchObject({ status: 403, body: { error: 'quota' } })
    expect((await phone.sync(100001, [book('b0', { title: 'cambiado' }, 2)])).status).toBe(200)
  })

  it('pocas consultas a D1 por petición, incluso con 200 registros', async () => {
    const { db, phone } = await twoDevices()
    const batch = Array.from({ length: LIMITS.pushBatch }, (_, i) => book(`b${i}`, { title: `t${i}` }, 1000))
    db.queries = 0
    expect((await phone.sync(0, batch)).status).toBe(200)
    // Sesión, lectura, cuota, batch y bajada.
    expect(db.queries).toBeLessThanOrEqual(5)
    db.queries = 0
    const changed = batch.map((b) => book(b.id, { title: `${b.data.title as string}!` }, 2000))
    expect((await phone.sync(200, changed)).status).toBe(200)
    expect(db.queries).toBeLessThanOrEqual(4)
  })

  it('la lectura de los registros que llegan usa la clave primaria (no recorre la cuenta entera)', async () => {
    const { db } = await twoDevices()
    const plan = db
      .rows<{ detail: string }>(
        `EXPLAIN QUERY PLAN SELECT r.kind, r.id, r.seq, r.data FROM json_each(?2) AS j CROSS JOIN records AS r
         WHERE r.user_id = ?1 AND r.kind = json_extract(j.value, '$[0]') AND r.id = json_extract(j.value, '$[1]')`,
        'u',
        '[]',
      )
      .map((p) => p.detail)
    expect(plan.join(' | ')).toMatch(/SEARCH r USING INDEX sqlite_autoindex_records_1 \(user_id=\? AND kind=\? AND id=\?\)/)
  })

  it('dropTies no cambia el resultado de la fusión (registros al azar con muchos empates)', () => {
    // Generador con semilla: siempre los mismos casos.
    let seed = 42
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31
      return seed % n
    }
    const values: unknown[] = [undefined, null, 0, 1, -1, '', 'a', 'b', true, false, [], [1, 2], [2, 1], { x: 1, y: 2 }, { y: 2, x: 1 }, { x: [1, { z: 0 }] }, ['a']]
    const fields = ['title', 'note', 'rating', 'tags', 'match', 'deleted']
    const make = (): SyncRecord => {
      const rec: SyncRecord = { id: 'b1', updatedAt: rand(4), clocks: {} }
      for (const f of fields) {
        const v = values[rand(values.length)]
        if (v !== undefined) rec[f] = structuredClone(v)
        const c = rand(5)
        if (c < 4) rec.clocks![f] = c // 0..3 (el 0 también), o sin reloj
      }
      return rec
    }
    for (let i = 0; i < 5000; i++) {
      const a = make()
      const b = make()
      // La mitad de las veces, b es una copia de a con algún cambio (el caso real).
      if (rand(2)) {
        Object.assign(b, structuredClone(a))
        const f = fields[rand(fields.length)]!
        b[f] = structuredClone(values[rand(values.length)])
        b.clocks = { ...b.clocks, [f]: rand(5) }
      }
      expect(canonical(mergeRecords(a, dropTies(a, b)))).toBe(canonical(mergeRecords(a, b)))
    }
  })

  it('la fusión del servidor es la misma que la de la app', async () => {
    const { phone, laptop } = await twoDevices()
    const a = book('b1', { title: 'A', note: 'n1', rating: 2 }, 1000, { note: 4000 })
    const b = book('b1', { title: 'B', note: 'n2', rating: 5 }, 1000, { title: 2000, rating: 3000 })
    await phone.sync(0, [a])
    const r = await laptop.sync(0, [b])
    expect(byId(r.body.changes)['book:b1']).toEqual(JSON.parse(canonical(mergeRecords(a.data, b.data))))
  })
})
