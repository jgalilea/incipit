/**
 * Contexto de cada petición y sesiones (docs/v2/sincronizacion.md §5).
 *
 * La sesión es un token aleatorio de 32 bytes en una cookie `HttpOnly`; en D1
 * solo se guarda su SHA-256, que es el id de la fila. Hacia fuera (lista de
 * dispositivos) se usa otro id derivado de ese, que no sirve para entrar.
 */
import { randomId, sha256 } from './crypto'
import type { Env } from './env'
import { ApiError, readCookie, sessionCookieName, sessionCookies } from './http'

export interface Ctx {
  request: Request
  env: Env
  url: URL
  /** Hora de la petición (ms). */
  now: number
  /** IP del cliente (`CF-Connecting-IP`), para el límite de peticiones sin sesión. */
  ip: string
  /** Cookies que llevará la respuesta si todo va bien. */
  setCookies: string[]
  /** Llegó una cookie de sesión que ya no vale: la respuesta 401 la borra. */
  staleSession?: boolean
}

export interface Session {
  /** SHA-256 del token (id de la fila en `sessions`). */
  id: string
  userId: string
  /** `users.seq` al empezar la petición. */
  userSeq: number
  /** `users.bytes` al empezar la petición: lo que ocupan sus registros. */
  userBytes: number
}

const DAY = 24 * 60 * 60 * 1000
/** Una sesión sin usar en un año caduca (como su cookie). */
const SESSION_MAX_IDLE = 365 * DAY
/** Longitud máxima del nombre de dispositivo que manda el cliente. */
export const DEVICE_LENGTH = 60

export function createCtx(request: Request, env: Env, now = Date.now()): Ctx {
  return {
    request,
    env,
    url: new URL(request.url),
    now,
    ip: request.headers.get('CF-Connecting-IP') ?? 'desconocida',
    setCookies: [],
  }
}

/** Aplica un límite de peticiones (si el binding existe: en las pruebas no). */
export async function rateLimit(binding: RateLimit | undefined, key: string): Promise<void> {
  if (!binding) return
  const { success } = await binding.limit({ key })
  if (!success) throw new ApiError('tooMany')
}

/** Límite de las rutas de entrada (sin sesión): por IP. */
export function limitAuth(ctx: Ctx): Promise<void> {
  return rateLimit(ctx.env.AUTH_LIMIT, ctx.ip)
}

/**
 * Prepara una sesión nueva para `userId` y deja sus cookies en el contexto. La
 * sentencia se devuelve para meterla en el mismo `batch` que lo demás.
 */
export async function newSession(ctx: Ctx, userId: string, device: string): Promise<D1PreparedStatement> {
  const token = randomId(32)
  const id = await sha256(token)
  ctx.setCookies.push(...sessionCookies(ctx.url, token))
  return ctx.env.DB.prepare(`INSERT INTO sessions (id, user_id, device, created_at, last_seen) VALUES (?1, ?2, ?3, ?4, ?4)`).bind(
    id,
    userId,
    device,
    ctx.now,
  )
}

/**
 * La sesión de la petición, o 401. Renueva `last_seen` y las cookies como mucho
 * una vez al día, y aplica el límite de peticiones por usuario.
 */
export async function requireSession(ctx: Ctx): Promise<Session> {
  const token = readCookie(ctx.request, sessionCookieName(ctx.url).name)
  if (!token) throw new ApiError('unauthorized')
  if (token.length > 64) {
    ctx.staleSession = true
    throw new ApiError('unauthorized')
  }
  const id = await sha256(token)
  const db = ctx.env.DB
  const row = await db
    .prepare(`SELECT s.user_id, s.last_seen, u.seq, u.bytes FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?1`)
    .bind(id)
    .first<{ user_id: string; last_seen: number; seq: number; bytes: number }>()
  if (!row) {
    ctx.staleSession = true
    throw new ApiError('unauthorized')
  }
  if (ctx.now - row.last_seen > SESSION_MAX_IDLE) {
    await db.prepare(`DELETE FROM sessions WHERE id = ?1`).bind(id).run()
    ctx.staleSession = true
    throw new ApiError('unauthorized')
  }
  await rateLimit(ctx.env.API_LIMIT, row.user_id)
  if (ctx.now - row.last_seen > DAY) {
    await db.prepare(`UPDATE sessions SET last_seen = ?2 WHERE id = ?1`).bind(id, ctx.now).run()
    ctx.setCookies.push(...sessionCookies(ctx.url, token))
  }
  return { id, userId: row.user_id, userSeq: row.seq, userBytes: row.bytes }
}

/** Id público de una sesión (lista de dispositivos): un hash del id, que no sirve para entrar. */
export async function publicSessionId(sessionId: string): Promise<string> {
  return (await sha256(`incipit:sesion:${sessionId}`)).slice(0, 22)
}
