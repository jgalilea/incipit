/**
 * Medidas de la fase 5: peticiones, D1 y bytes de cada sincronización, con el motor y el Worker de verdad
 * y el D1 simulado de las pruebas. Solo con MEDIR:
 *
 *   MEDIR=antes npx vitest run src/sync/medidas.test.ts
 *
 * Deja datos/medidas/<nombre>/d1.json (git lo ignora). Las filas son las que devuelve o cambia cada
 * sentencia en SQLite (con los triggers), no las «filas leídas y escritas» que factura D1, que además
 * cuentan los índices y lo recorrido sin devolver.
 */
import { execSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { describe, it, vi } from 'vitest'
import { syntheticBackup } from '../../tests/e2e/biblioteca'
import { activate, device, fakeFetch, linkWithKey, setupDevices, sync, workerEnv } from './testing'

const MEDIR = process.env.MEDIR
const SIZES = (process.env.MEDIR_LIBROS ?? '300,1000,3000,5000').split(',').map(Number)

interface Counted {
  sql: string
  params: unknown[]
}
interface Db {
  queries: number
  execute: (...a: Counted['params']) => { results: unknown[]; meta: { rows_written: number } }
}

setupDevices()

describe.skipIf(!MEDIR)('medidas de la sincronización', () => {
  const results: Record<string, unknown> = {}

  it.each(SIZES)('con %i libros', { timeout: 600_000 }, async (n) => {
    const db = (workerEnv() as { DB: Db }).DB
    const count = { requests: 0, statements: 0, rowsReturned: 0, rowsWritten: 0, bytesUp: 0, bytesDown: 0 }
    const execute = db.execute.bind(db)
    db.execute = (...args) => {
      const out = execute(...args)
      count.statements++
      count.rowsReturned += out.results.length
      count.rowsWritten += out.meta.rows_written
      return out
    }
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const res = await fakeFetch(input, init)
      count.requests++
      count.bytesUp += typeof init.body === 'string' ? Buffer.byteLength(init.body) : 0
      count.bytesDown += (await res.clone().arrayBuffer()).byteLength
      return res
    })
    const measure = async (act: () => Promise<unknown>) => {
      const q0 = db.queries
      for (const k of Object.keys(count) as (keyof typeof count)[]) count[k] = 0
      const t0 = performance.now()
      await act()
      return { ...count, d1RoundTrips: db.queries - q0, ms: Math.round(performance.now() - t0) }
    }

    const phone = await device('movil')
    const backup = syntheticBackup(n)
    await phone.db.books.bulkAdd(backup.books as never)
    await phone.db.readings.bulkAdd(backup.readings as never)

    let key = ''
    const out: Record<string, unknown> = { books: n, readings: backup.readings.length }
    try {
      out.activar = await measure(async () => (key = await activate(phone)))
      out.sinCambios = await measure(() => sync(phone))
      await phone.repo.updateBook(backup.books[1]!.id, { rating: 3 })
      out.unCambio = await measure(() => sync(phone))
      const tablet = await device('tableta')
      out.vincularOtro = await measure(() => linkWithKey(tablet, key))
      out.sinCambiosEnElOtro = await measure(() => sync(tablet))
    } catch (e) {
      out.error = String(e)
    }
    results[n] = out
    const dir = new URL(`../../datos/medidas/${MEDIR === '1' ? 'ultima' : MEDIR}/`, import.meta.url)
    mkdirSync(dir, { recursive: true })
    const commit = execSync('git rev-parse --short HEAD').toString().trim()
    writeFileSync(new URL('d1.json', dir), JSON.stringify({ commit, date: new Date().toISOString(), results }, null, 2))
    console.log(JSON.stringify(out))
  })
})
