/**
 * D1 simulado sobre `node:sqlite` para probar el Worker en Node.
 *
 * Imita lo que usa el Worker: `prepare().bind().first()/all()/run()/raw()`,
 * `batch()` como transacción y `exec()`, con la misma forma de resultados
 * (`{ results, success, meta: { changes, last_row_id, … } }`) y los BLOB como
 * listas de números, como D1. También hace cumplir algunos límites de D1 en el
 * plan gratuito (100 parámetros y 100 KB de SQL por sentencia, 2 MB por valor) y
 * cuenta las consultas (un `batch` cuenta como una) para comprobar el tope de
 * 50 por petición.
 */
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'

const MAX_PARAMS = 100
const MAX_SQL_BYTES = 100_000
const MAX_VALUE_BYTES = 2_000_000

type Row = Record<string, unknown>

function toSqlite(value: unknown): SQLInputValue {
  if (value === undefined) throw new TypeError('D1_TYPE_ERROR: Type "undefined" not supported')
  if (value === null || typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') {
    if (typeof value === 'string' && Buffer.byteLength(value) > MAX_VALUE_BYTES) throw new Error('D1: valor de más de 2 MB')
    return value
  }
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  throw new TypeError(`D1_TYPE_ERROR: tipo no admitido (${typeof value})`)
}

/** D1 devuelve los BLOB como listas de números. */
function fromSqlite(row: Row): Row {
  const out: Row = {}
  for (const [k, v] of Object.entries(row)) out[k] = v instanceof Uint8Array ? Array.from(v) : v
  return out
}

export class FakeD1 {
  readonly sqlite: DatabaseSync
  /** Consultas hechas (un batch cuenta como una). */
  queries = 0
  /** Se llama antes de cada batch: para simular otro dispositivo que escribe entre medias. */
  beforeBatch?: (statements: FakeStatement[]) => void | Promise<void>
  private readonly cache = new Map<string, StatementSync>()

  constructor() {
    this.sqlite = new DatabaseSync(':memory:')
  }

  prepare(sql: string): FakeStatement {
    if (Buffer.byteLength(sql) > MAX_SQL_BYTES) throw new Error('D1: sentencia SQL de más de 100 KB')
    return new FakeStatement(this, sql, [])
  }

  async batch(statements: FakeStatement[]): Promise<D1Result[]> {
    await this.beforeBatch?.(statements)
    this.queries++
    this.sqlite.exec('BEGIN')
    try {
      const results = statements.map((s) => this.execute(s.sql, s.params))
      this.sqlite.exec('COMMIT')
      return results
    } catch (e) {
      this.sqlite.exec('ROLLBACK')
      throw e
    }
  }

  async exec(sql: string): Promise<D1ExecResult> {
    this.queries++
    this.sqlite.exec(sql)
    return { count: sql.split(';').filter((s) => s.trim()).length, duration: 0 }
  }

  /** Ejecuta una sentencia y devuelve el resultado con la forma de D1. */
  execute(sql: string, params: unknown[]): D1Result<Row> {
    if (params.length > MAX_PARAMS) throw new Error('D1: más de 100 parámetros')
    let stmt = this.cache.get(sql)
    if (!stmt) {
      stmt = this.sqlite.prepare(sql)
      this.cache.set(sql, stmt)
    }
    const before = this.totalChanges()
    const rows = stmt.all(...params.map(toSqlite)) as Row[]
    // total_changes() también cuenta lo que hacen los triggers; `changes` en D1
    // es solo lo que cambió la propia sentencia (changes() de SQLite). Tras un
    // SELECT, changes() sigue valiendo lo de la última escritura: por eso se mira
    // antes si la sentencia escribió algo.
    const written = this.totalChanges() - before
    const own = written > 0 ? Number((this.sqlite.prepare('SELECT changes() AS n').get() as { n: number }).n) : 0
    const last = this.sqlite.prepare('SELECT last_insert_rowid() AS r').get() as { r: number }
    return {
      results: rows.map(fromSqlite),
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: rows.length,
        rows_written: written,
        last_row_id: Number(last.r),
        changed_db: written > 0,
        changes: own,
      },
    }
  }

  private totalChanges(): number {
    return Number((this.sqlite.prepare('SELECT total_changes() AS n').get() as { n: number }).n)
  }

  /** Para las pruebas: consulta directa. */
  rows<T = Row>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.sqlite.prepare(sql).all(...params) as T[]
  }

  asD1(): D1Database {
    return this as unknown as D1Database
  }
}

export class FakeStatement {
  constructor(
    private readonly db: FakeD1,
    readonly sql: string,
    readonly params: unknown[],
  ) {}

  bind(...values: unknown[]): FakeStatement {
    return new FakeStatement(this.db, this.sql, values)
  }

  async all<T = Row>(): Promise<D1Result<T>> {
    this.db.queries++
    return this.db.execute(this.sql, this.params) as D1Result<T>
  }

  async run<T = Row>(): Promise<D1Result<T>> {
    return this.all<T>()
  }

  async first<T = Row>(column?: string): Promise<T | null> {
    const { results } = await this.all<Row>()
    const row = results[0]
    if (!row) return null
    if (column === undefined) return row as T
    if (!(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: ${column}`)
    return row[column] as T
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const { results } = await this.all<Row>()
    const arrays = results.map((r) => Object.values(r))
    if (options?.columnNames) return [Object.keys(results[0] ?? {}), ...arrays] as T[]
    return arrays as T[]
  }
}
