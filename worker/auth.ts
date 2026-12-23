/**
 * Cuentas, claves, códigos de vinculación y dispositivos (docs/v2/sincronizacion.md
 * §5 y §6). La cuenta es una clave aleatoria de 128 bits: el servidor solo
 * guarda su SHA-256 (con tanta entropía no hace falta un hash lento).
 */
import { isCode, isKey, newCode, newKey, normalize } from '../src/sync/key'
import { LINK_CODE_TTL, type AccountCreated, type AccountInfo, type DeviceInfo, type LinkCode, type PasskeyInfo } from '../src/sync/protocol'
import { randomId, sha256 } from './crypto'
import { ApiError, json, readJson, sessionCookies, shortText } from './http'
import { type Ctx, DEVICE_LENGTH, limitAuth, newSession, publicSessionId, requireSession } from './session'

export { LINK_CODE_TTL }
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
/** Valor del secreto que, solo en localhost, se salta Turnstile (desarrollo y pruebas). */
export const TURNSTILE_BYPASS = 'local-bypass'

const ok = (): Response => json({ ok: true })

/** Huella pública de la clave (`AccountInfo.keyId`): el principio de su SHA-256 en hexadecimal. */
export function keyId(keyHash: string): string {
  return keyHash.slice(0, 12)
}

function isLocalhost(url: URL): boolean {
  return url.hostname === 'localhost' || url.hostname === '127.0.0.1'
}

/**
 * Comprueba el token de Turnstile con siteverify. Falla cerrado: sin secreto no
 * se crean cuentas. El token tiene que haberse resuelto en esta misma web (el
 * `hostname` que devuelve siteverify es el de la petición).
 */
async function verifyTurnstile(ctx: Ctx, token: unknown): Promise<void> {
  const secret = ctx.env.TURNSTILE_SECRET
  if (!secret) {
    console.error('Falta el secreto TURNSTILE_SECRET: no se pueden crear cuentas.')
    throw new ApiError('server')
  }
  if (secret === TURNSTILE_BYPASS && isLocalhost(ctx.url)) return
  // Los tokens de Turnstile tienen como mucho 2048 caracteres.
  if (typeof token !== 'string' || !token || token.length > 2048) throw new ApiError('turnstile')
  const form = new URLSearchParams({ secret, response: token })
  if (ctx.ip !== 'desconocida') form.set('remoteip', ctx.ip)
  let outcome: { success?: unknown; hostname?: unknown }
  try {
    const res = await fetch(SITEVERIFY, { method: 'POST', body: form })
    if (!res.ok) throw new Error(`siteverify: ${res.status}`)
    outcome = (await res.json()) as { success?: unknown; hostname?: unknown }
  } catch (e) {
    console.error('Turnstile no responde:', e)
    throw new ApiError('server')
  }
  if (outcome.success !== true || outcome.hostname !== ctx.url.hostname) throw new ApiError('turnstile')
}

/** `POST /api/account` `{ turnstile, device }`: crea la cuenta, abre sesión y devuelve la clave. */
export async function createAccount(ctx: Ctx): Promise<Response> {
  await limitAuth(ctx)
  const body = await readJson(ctx.request)
  await verifyTurnstile(ctx, body.turnstile)
  const key = newKey()
  const userId = randomId(16)
  const db = ctx.env.DB
  await db.batch([
    db.prepare(`INSERT INTO users (id, key_hash, created_at, seq) VALUES (?1, ?2, ?3, 0)`).bind(userId, await sha256(normalize(key)), ctx.now),
    await newSession(ctx, userId, shortText(body.device, DEVICE_LENGTH)),
  ])
  return json({ key } satisfies AccountCreated)
}

/** `POST /api/login/key` `{ key, device }`: entra con la clave (acepta minúsculas, espacios y O/0, I/L/1). */
export async function loginWithKey(ctx: Ctx): Promise<Response> {
  await limitAuth(ctx)
  const body = await readJson(ctx.request)
  const key = typeof body.key === 'string' && body.key.length <= 100 ? normalize(body.key) : ''
  if (!isKey(key)) throw new ApiError('invalidKey')
  const db = ctx.env.DB
  const user = await db.prepare(`SELECT id FROM users WHERE key_hash = ?1`).bind(await sha256(key)).first<{ id: string }>()
  if (!user) throw new ApiError('invalidKey')
  await (await newSession(ctx, user.id, shortText(body.device, DEVICE_LENGTH))).run()
  return ok()
}

/** `POST /api/link`: código de vinculación de un solo uso que caduca a los 10 minutos. */
export async function createLinkCode(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const code = newCode()
  const expiresAt = ctx.now + LINK_CODE_TTL
  const db = ctx.env.DB
  await db.batch([
    // De paso, fuera los caducados (de cualquier cuenta).
    db.prepare(`DELETE FROM link_codes WHERE expires_at < ?1`).bind(ctx.now),
    db.prepare(`INSERT INTO link_codes (id, user_id, expires_at) VALUES (?1, ?2, ?3)`).bind(await sha256(normalize(code)), session.userId, expiresAt),
  ])
  return json({ code, expiresAt } satisfies LinkCode)
}

/** `POST /api/login/link` `{ code, device }`: canjea el código (se borra al usarlo) y abre sesión. */
export async function loginWithLinkCode(ctx: Ctx): Promise<Response> {
  await limitAuth(ctx)
  const body = await readJson(ctx.request)
  const code = typeof body.code === 'string' && body.code.length <= 40 ? normalize(body.code) : ''
  if (!isCode(code)) throw new ApiError('invalidCode')
  const db = ctx.env.DB
  const row = await db
    .prepare(`DELETE FROM link_codes WHERE id = ?1 RETURNING user_id, expires_at`)
    .bind(await sha256(code))
    .first<{ user_id: string; expires_at: number }>()
  if (!row || row.expires_at < ctx.now) throw new ApiError('invalidCode')
  await (await newSession(ctx, row.user_id, shortText(body.device, DEVICE_LENGTH))).run()
  return ok()
}

/** `GET /api/account`: fecha de alta, dispositivos (sesiones), passkeys y número de registros. */
/** Los dispositivos vinculados, como los da `/api/account`. */
async function devicesOf(rows: { id: string; device: string; created_at: number; last_seen: number }[], current: string): Promise<DeviceInfo[]> {
  return Promise.all(
    rows.map(async (s) => ({
      id: await publicSessionId(s.id),
      device: s.device,
      createdAt: s.created_at,
      lastSeen: s.last_seen,
      current: s.id === current,
    })),
  )
}

/**
 * GET /api/devices: solo los dispositivos vinculados. Lo consulta el QR cada 4 s mientras se ve
 * (para avisar cuando otro lo usa): sin contar los registros, que con 20.000 eran 20.000 filas
 * leídas de D1 en cada consulta (segunda revisión independiente, 24-12-2026).
 */
export async function accountDevices(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const { results } = await ctx.env.DB.prepare(`SELECT id, device, created_at, last_seen FROM sessions WHERE user_id = ?1 ORDER BY created_at`)
    .bind(session.userId)
    .all<{ id: string; device: string; created_at: number; last_seen: number }>()
  return json({ devices: await devicesOf(results, session.id) })
}

export async function accountInfo(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const db = ctx.env.DB
  const uid = session.userId
  const [user, sessions, passkeys, count] = await db.batch([
    db.prepare(`SELECT created_at, key_hash FROM users WHERE id = ?1`).bind(uid),
    db.prepare(`SELECT id, device, created_at, last_seen FROM sessions WHERE user_id = ?1 ORDER BY created_at`).bind(uid),
    db.prepare(`SELECT id, device, created_at, last_used FROM passkeys WHERE user_id = ?1 ORDER BY created_at`).bind(uid),
    db.prepare(`SELECT COUNT(*) AS n FROM records WHERE user_id = ?1`).bind(uid),
  ])
  const u = user!.results[0] as { created_at: number; key_hash: string } | undefined
  if (!u) throw new ApiError('unauthorized')
  const devices = await devicesOf(sessions!.results as { id: string; device: string; created_at: number; last_seen: number }[], session.id)
  const keys: PasskeyInfo[] = (passkeys!.results as { id: string; device: string; created_at: number; last_used: number | null }[]).map((p) => ({
    id: p.id,
    device: p.device,
    createdAt: p.created_at,
    lastUsed: p.last_used,
  }))
  const records = (count!.results[0] as { n: number } | undefined)?.n ?? 0
  return json({ createdAt: u.created_at, keyId: keyId(u.key_hash), devices, passkeys: keys, records } satisfies AccountInfo)
}

/** `POST /api/account/key`: clave nueva; la anterior deja de valer. Las sesiones siguen abiertas. */
export async function rotateKey(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const key = newKey()
  await ctx.env.DB.prepare(`UPDATE users SET key_hash = ?2 WHERE id = ?1`).bind(session.userId, await sha256(normalize(key))).run()
  return json({ key } satisfies AccountCreated)
}

/** `DELETE /api/account`: borra de verdad todo lo de la cuenta, en una transacción. */
export async function deleteAccount(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const db = ctx.env.DB
  const uid = session.userId
  await db.batch([
    db.prepare(`DELETE FROM records WHERE user_id = ?1`).bind(uid),
    db.prepare(`DELETE FROM sessions WHERE user_id = ?1`).bind(uid),
    db.prepare(`DELETE FROM passkeys WHERE user_id = ?1`).bind(uid),
    db.prepare(`DELETE FROM challenges WHERE user_id = ?1`).bind(uid),
    db.prepare(`DELETE FROM link_codes WHERE user_id = ?1`).bind(uid),
    db.prepare(`DELETE FROM users WHERE id = ?1`).bind(uid),
  ])
  ctx.setCookies.push(...sessionCookies(ctx.url, null))
  return ok()
}

/** `POST /api/logout`: cierra la sesión de este dispositivo. */
export async function logout(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  await ctx.env.DB.prepare(`DELETE FROM sessions WHERE id = ?1 AND user_id = ?2`).bind(session.id, session.userId).run()
  ctx.setCookies.push(...sessionCookies(ctx.url, null))
  return ok()
}

/** `DELETE /api/sessions/:id`: desvincula un dispositivo de la misma cuenta (con el id público de `GET /api/account`). */
export async function deleteSession(ctx: Ctx, publicId: string): Promise<Response> {
  const session = await requireSession(ctx)
  const db = ctx.env.DB
  const { results } = await db.prepare(`SELECT id FROM sessions WHERE user_id = ?1`).bind(session.userId).all<{ id: string }>()
  let target: string | undefined
  for (const s of results) if ((await publicSessionId(s.id)) === publicId) target = s.id
  if (!target) throw new ApiError('notFound')
  await db.prepare(`DELETE FROM sessions WHERE id = ?1 AND user_id = ?2`).bind(target, session.userId).run()
  // Si era esta misma, es como cerrar sesión.
  if (target === session.id) ctx.setCookies.push(...sessionCookies(ctx.url, null))
  return ok()
}
