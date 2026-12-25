/**
 * Worker de Incipit: la API de cuentas y sincronización (docs/v2/sincronizacion.md).
 *
 * Solo recibe `/api/*` (`runWorkerFirst` en cloudflare.config.ts); la PWA la
 * sirven los recursos estáticos. Usa solo `Request`, `Response`, Web Crypto y
 * D1 (y Workers AI para traducir sinopsis), así que las pruebas lo ejecutan en Node (worker/test).
 */
import { accountDevices, accountInfo, createAccount, createLinkCode, deleteAccount, deleteSession, loginWithKey, loginWithLinkCode, logout, rotateKey } from './auth'
import type { ApiErrorCode } from '../src/sync/protocol'
import type { Env } from './env'
import { ApiError, checkWriteRequest, errorResponse, LINKED_COOKIE, readCookie, sessionCookies } from './http'
import { login, loginOptions, register, registerOptions, removePasskey } from './passkeys'
import { ensureSchema } from './schema'
import { type Ctx, createCtx } from './session'
import { sync } from './sync'
import { translateProxy } from './translate'
import { wikidataProxy } from './wikidata'

type Handler = (ctx: Ctx, param: string) => Promise<Response>

/** Rutas: método, ruta (con `:id` como mucho al final) y manejador. */
const ROUTES: [string, string, Handler][] = [
  ['POST', '/api/account', createAccount],
  ['GET', '/api/account', accountInfo],
  ['GET', '/api/devices', accountDevices],
  ['DELETE', '/api/account', deleteAccount],
  ['POST', '/api/account/key', rotateKey],
  ['POST', '/api/login/key', loginWithKey],
  ['POST', '/api/link', createLinkCode],
  ['POST', '/api/login/link', loginWithLinkCode],
  ['POST', '/api/passkeys/register/options', registerOptions],
  ['POST', '/api/passkeys/register', register],
  ['POST', '/api/login/passkey/options', loginOptions],
  ['POST', '/api/login/passkey', login],
  ['DELETE', '/api/passkeys/:id', removePasskey],
  ['POST', '/api/logout', logout],
  ['DELETE', '/api/sessions/:id', deleteSession],
  ['POST', '/api/sync', sync],
  ['POST', '/api/wikidata', wikidataProxy],
  ['POST', '/api/translate', translateProxy],
]

function route(method: string, path: string): { handler: Handler; param: string } | null {
  for (const [m, pattern, handler] of ROUTES) {
    if (m !== method) continue
    if (pattern.endsWith('/:id')) {
      const prefix = pattern.slice(0, -3)
      if (!path.startsWith(prefix)) continue
      const rest = path.slice(prefix.length)
      if (!rest || rest.includes('/')) continue
      try {
        return { handler, param: decodeURIComponent(rest) }
      } catch {
        return null
      }
    }
    if (pattern === path) return { handler, param: '' }
  }
  return null
}

/**
 * Qué error de D1 es (mensajes de https://developers.cloudflare.com/d1/observability/debug-d1/).
 * Los límites diarios del plan gratuito y la base llena tienen su código; lo pasajero
 * (sobrecarga, reinicios, cortes de red con D1), `busy`; lo demás, `server`.
 */
export function d1ErrorCode(e: unknown): ApiErrorCode {
  const text = `${e instanceof Error ? e.message : String(e)} ${e instanceof Error && e.cause instanceof Error ? e.cause.message : ''}`
  if (/free tier daily row (read|write) limit/i.test(text)) return 'dailyLimit'
  if (/maximum DB size|maximum account storage|SQLITE_FULL|database or disk is full/i.test(text)) return 'serverFull'
  if (/overloaded|object to be reset|DB reset|Network connection lost|transient issue|Replica disconnected|exceeded timeout/i.test(text)) return 'busy'
  return 'server'
}

export async function handle(request: Request, env: Env): Promise<Response> {
  const ctx = createCtx(request, env)
  try {
    const match = route(request.method, ctx.url.pathname)
    if (!match) throw new ApiError('notFound')
    if (request.method !== 'GET') checkWriteRequest(request, ctx.url)
    // El plan B de Wikidata y la traducción no usan la base de datos.
    if (match.handler !== wikidataProxy && match.handler !== translateProxy) await ensureSchema(env.DB)
    const res = await match.handler(ctx, match.param)
    for (const cookie of ctx.setCookies) res.headers.append('Set-Cookie', cookie)
    return res
  } catch (e) {
    if (e instanceof ApiError) {
      const res = errorResponse(e.code, e.status)
      // La sesión de la cookie ya no existe (desvinculada o cuenta borrada), o solo queda la cookie
      // compañera: fuera las cookies. Si no, la app volvería a intentar vincularse en cada arranque.
      if (e.code === 'unauthorized' && (ctx.staleSession || readCookie(request, LINKED_COOKIE) !== null))
        for (const c of sessionCookies(ctx.url, null)) res.headers.append('Set-Cookie', c)
      return res
    }
    console.error('Error en la API:', e)
    // Los límites de D1 tienen su propio código, para que la app diga qué pasa y cuándo reintentar.
    const code = d1ErrorCode(e)
    return errorResponse(code)
  }
}

export default {
  fetch: (request, env) => handle(request, env),
} satisfies ExportedHandler<Env>
