/**
 * Piezas comunes de la API: respuestas JSON, errores, lectura del cuerpo con
 * límite, comprobaciones contra peticiones de otros sitios y cookies.
 */
import { type ApiErrorCode, LIMITS } from '../src/sync/protocol'

/** Estado HTTP de cada código de error (se puede cambiar al lanzarlo). */
const STATUS: Record<ApiErrorCode, number> = {
  unauthorized: 401,
  badRequest: 400,
  badOrigin: 403,
  tooLarge: 413,
  tooMany: 429,
  quota: 403,
  turnstile: 403,
  invalidKey: 401,
  invalidCode: 401,
  passkey: 400,
  notFound: 404,
  server: 500,
  dailyLimit: 503,
  serverFull: 507,
  busy: 503,
  aiLimit: 429,
}

/** Error de la API: se convierte en `{ error: código }` con su estado. */
export class ApiError extends Error {
  readonly status: number
  constructor(
    readonly code: ApiErrorCode,
    status?: number,
  ) {
    super(code)
    this.status = status ?? STATUS[code]
  }
}

/** Cabeceras de todas las respuestas de la API: nada se guarda en cachés. */
function apiHeaders(): Headers {
  return new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
}

/** Respuesta JSON. */
export function json(body: unknown, status = 200): Response {
  return jsonText(JSON.stringify(body), status)
}

/** Respuesta con un JSON ya escrito (la bajada de /api/sync se monta a mano para no volver a serializar). */
export function jsonText(text: string, status = 200): Response {
  return new Response(text, { status, headers: apiHeaders() })
}

export function errorResponse(code: ApiErrorCode, status = STATUS[code]): Response {
  return json({ error: code }, status)
}

/**
 * Peticiones que cambian algo (todo lo que no es GET): `Content-Type:
 * application/json` obligatorio (un formulario de otro sitio no puede ponerlo
 * sin permiso CORS) y, si llega `Origin`, tiene que ser el propio.
 */
export function checkWriteRequest(request: Request, url: URL): void {
  const type = request.headers.get('Content-Type') ?? ''
  if (!/^application\/json\s*(;|$)/i.test(type)) throw new ApiError('badOrigin')
  const origin = request.headers.get('Origin')
  if (origin !== null && origin !== url.origin) throw new ApiError('badOrigin')
}

/**
 * Lee el cuerpo JSON (un objeto) sin pasar de `LIMITS.requestBytes`. Un cuerpo
 * vacío cuenta como `{}`.
 */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get('Content-Length') ?? 0)
  if (declared > LIMITS.requestBytes) throw new ApiError('tooLarge')
  if (!request.body) return {}
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value as Uint8Array
      size += chunk.byteLength
      if (size > LIMITS.requestBytes) {
        await reader.cancel().catch(() => undefined)
        throw new ApiError('tooLarge')
      }
      text += decoder.decode(chunk, { stream: true })
    }
    text += decoder.decode()
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError('badRequest')
  }
  if (!text.trim()) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new ApiError('badRequest')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new ApiError('badRequest')
  return parsed as Record<string, unknown>
}

/** Texto corto que manda el cliente (nombre del dispositivo): sin caracteres de control y recortado. */
export function shortText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  return [...clean].slice(0, max).join('')
}

// --- Cookies ---

/** Nombre de la cookie compañera (sin HttpOnly): la app sabe que hay sesión aunque iOS borre sus datos. */
export const LINKED_COOKIE = 'incipit_linked'

/** Un año, en segundos. */
export const COOKIE_MAX_AGE = 365 * 24 * 60 * 60

/**
 * Según el protocolo: en https la cookie de sesión es `__Host-incipit` con
 * `Secure`; en http (desarrollo y pruebas, también desde el móvil con la IP de
 * la red local) se llama `incipit` y no lleva `Secure`, que el navegador no
 * guardaría. En producción nunca hay http: todo `.dev` está en la lista de
 * precarga de HSTS.
 */
export function sessionCookieName(url: URL): { name: string; secure: boolean } {
  return url.protocol === 'https:' ? { name: '__Host-incipit', secure: true } : { name: 'incipit', secure: false }
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('Cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    if (part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim()
  }
  return null
}

/** Las dos cookies de la sesión (o su borrado, con `token` nulo). */
export function sessionCookies(url: URL, token: string | null): string[] {
  const { name, secure } = sessionCookieName(url)
  const age = token === null ? 0 : COOKIE_MAX_AGE
  const tail = `Path=/; Max-Age=${age}; SameSite=Lax${secure ? '; Secure' : ''}`
  return [`${name}=${token ?? ''}; HttpOnly; ${tail}`, `${LINKED_COOKIE}=${token === null ? '' : '1'}; ${tail}`]
}
