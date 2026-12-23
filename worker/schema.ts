/**
 * Esquema de D1 (docs/v2/sincronizacion.md §7). El Worker lo crea si no existe
 * y lo comprueba una vez por instancia, así el despliegue no necesita
 * migraciones aparte. Si algún día cambia, se sube `SCHEMA_VERSION` y se añaden
 * aquí las sentencias que lo pongan al día (siempre idempotentes).
 *
 * Fechas en milisegundos (como `stamp()` en la app).
 */
export const SCHEMA_VERSION = 1

export const SCHEMA: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  // key_hash = SHA-256 de la clave normalizada (hexadecimal); seq = último número de cambio dado a
  // sus registros; bytes = lo que ocupan sus registros (lo mantienen los triggers de abajo).
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    key_hash TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    seq INTEGER NOT NULL DEFAULT 0,
    bytes INTEGER NOT NULL DEFAULT 0
  )`,
  // id = SHA-256 del token de la cookie: con la base no se puede entrar.
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    device TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  // id = credentialId (base64url); public_key en COSE.
  `CREATE TABLE IF NOT EXISTS passkeys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    public_key BLOB NOT NULL,
    counter INTEGER NOT NULL,
    transports TEXT,
    device TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    last_used INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS passkeys_user ON passkeys (user_id)`,
  // id = el propio reto (base64url). user_id solo en los de registro.
  `CREATE TABLE IF NOT EXISTS challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    kind TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS challenges_expiry ON challenges (expires_at)`,
  `CREATE INDEX IF NOT EXISTS challenges_user ON challenges (user_id)`,
  // id = SHA-256 del código normalizado.
  `CREATE TABLE IF NOT EXISTS link_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS link_codes_expiry ON link_codes (expires_at)`,
  `CREATE INDEX IF NOT EXISTS link_codes_user ON link_codes (user_id)`,
  // data = el registro en JSON canónico (claves ordenadas, con relojes).
  `CREATE TABLE IF NOT EXISTS records (
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    data TEXT NOT NULL,
    PRIMARY KEY (user_id, kind, id)
  )`,
  // Único: cada cambio tiene su número; la bajada recorre los registros por él.
  `CREATE UNIQUE INDEX IF NOT EXISTS records_seq ON records (user_id, seq)`,
  // users.bytes, exacto y atómico: lo actualiza SQLite en la misma sentencia que
  // cambia el registro (también en el UPDATE de un upsert y al borrar la cuenta).
  // `length` de un TEXT cuenta caracteres (en español, casi lo mismo que bytes).
  `CREATE TRIGGER IF NOT EXISTS records_bytes_insert AFTER INSERT ON records BEGIN
    UPDATE users SET bytes = bytes + length(NEW.data) WHERE id = NEW.user_id;
  END`,
  `CREATE TRIGGER IF NOT EXISTS records_bytes_update AFTER UPDATE OF data ON records BEGIN
    UPDATE users SET bytes = bytes - length(OLD.data) + length(NEW.data) WHERE id = NEW.user_id;
  END`,
  `CREATE TRIGGER IF NOT EXISTS records_bytes_delete AFTER DELETE ON records BEGIN
    UPDATE users SET bytes = bytes - length(OLD.data) WHERE id = OLD.user_id;
  END`,
]

/**
 * Comprobación de esta instancia, una vez por base (`env.DB` es el mismo objeto
 * en todas las peticiones de una instancia; en las pruebas, cada una trae la
 * suya). Si falla, se reintenta en la siguiente petición.
 */
const checked = new WeakMap<D1Database, Promise<void>>()

export function ensureSchema(db: D1Database): Promise<void> {
  let ready = checked.get(db)
  if (!ready) {
    ready = checkSchema(db).catch((e: unknown) => {
      checked.delete(db)
      throw e
    })
    checked.set(db, ready)
  }
  return ready
}

async function checkSchema(db: D1Database): Promise<void> {
  try {
    const row = await db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).first<{ value: string }>()
    if (row && Number(row.value) >= SCHEMA_VERSION) return
  } catch {
    // La tabla meta aún no existe: base nueva.
  }
  await db.batch([
    ...SCHEMA.map((sql) => db.prepare(sql)),
    db.prepare(`INSERT INTO meta (key, value) VALUES ('schema', ?1) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).bind(String(SCHEMA_VERSION)),
  ])
}
