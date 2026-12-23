/**
 * Worker de Incipit: la API de cuentas y sincronización (docs/v2/sincronizacion.md).
 *
 * Solo recibe `/api/*` (`runWorkerFirst` en cloudflare.config.ts); la PWA la
 * sirven los recursos estáticos. Usa solo `Request`, `Response`, Web Crypto y
 * D1, así que las pruebas lo ejecutan en Node (worker/test).
 */
import { accountInfo, createAccount, createLinkCode, deleteAccount, deleteSession, loginWithKey, loginWithLinkCode, logout, rotateKey } from './auth'
import type { Env } from './env'
import { ApiError, checkWriteRequest, errorResponse, sessionCookies } from './http'
import { login, loginOptions, register, registerOptions, removePasskey } from './passkeys'
import { ensureSchema } from './schema'
import { type Ctx, createCtx } from './session'
import { sync } from './sync'

type Handler = (ctx: Ctx, param: string) => Promise<Response>

/** Rutas: método, ruta (con `:id` como mucho al final) y manejador. */
const ROUTES: [string, string, Handler][] = [
  ['POST', '/api/account', createAccount],
  ['GET', '/api/account', accountInfo],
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

export async function handle(request: Request, env: Env): Promise<Response> {
  const ctx = createCtx(request, env)
  try {
    const match = route(request.method, ctx.url.pathname)
    if (!match) throw new ApiError('notFound')
    if (request.method !== 'GET') checkWriteRequest(request, ctx.url)
    await ensureSchema(env.DB)
    const res = await match.handler(ctx, match.param)
    for (const cookie of ctx.setCookies) res.headers.append('Set-Cookie', cookie)
    return res
  } catch (e) {
    if (e instanceof ApiError) {
      const res = errorResponse(e.code, e.status)
      // La sesión de la cookie ya no existe (desvinculada o cuenta borrada): fuera las cookies.
      if (e.code === 'unauthorized' && ctx.staleSession) for (const c of sessionCookies(ctx.url, null)) res.headers.append('Set-Cookie', c)
      return res
    }
    console.error('Error en la API:', e)
    return errorResponse('server')
  }
}

export default {
  fetch: (request, env) => handle(request, env),
} satisfies ExportedHandler<Env>
