/**
 * Cliente de la API del Worker (docs/v2/sincronizacion.md §6). Mismo origen:
 * la cookie de sesión (`HttpOnly`) viaja sola.
 */
import { syncLog } from './log'
import type { AccountCreated, AccountInfo, ApiErrorCode, DeviceInfo, LinkCode, SyncRequest, SyncResponse } from './protocol'

/**
 * Error de la API con su código; `network` si no hubo respuesta y `blocked` si
 * la base de datos de este dispositivo no respondió (otra pestaña la tiene ocupada).
 */
export class SyncApiError extends Error {
  constructor(
    readonly code: ApiErrorCode | 'network' | 'blocked',
    readonly status = 0,
  ) {
    super(code)
  }
}

/**
 * Plazo de cada petición. Sin él, una petición que se queda colgada (Android
 * congela las pestañas al cambiar de app) dejaba la sincronización en
 * «Sincronizando…» para siempre. Pasado el plazo cuenta como fallo de red y se
 * reintenta más tarde.
 */
export const REQUEST_TIMEOUT = 30_000

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController()
  const timeout = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT)
  const onAbort = () => ctrl.abort()
  signal?.addEventListener('abort', onAbort)
  const started = Date.now()
  // La consulta de la cuenta se repite cada pocos segundos con el QR a la vista: solo se anota si falla.
  const quiet = method === 'GET' && (path === '/api/account' || path === '/api/devices')
  let res: Response
  let data: unknown = null
  try {
    try {
      res = await fetch(path, {
        method,
        credentials: 'same-origin',
        cache: 'no-store',
        // El Worker exige JSON en todo lo que no es GET (también en DELETE sin cuerpo).
        headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
        signal: ctrl.signal,
      })
    } catch (e) {
      syncLog(`${method} ${path} → sin respuesta tras ${Date.now() - started} ms (${ctrl.signal.aborted ? 'plazo agotado' : e instanceof Error ? e.name : 'error'})`)
      if (signal?.aborted && e instanceof DOMException && e.name === 'AbortError') throw e
      throw new SyncApiError('network')
    }
    try {
      data = await res.json()
    } catch {
      // Una respuesta sin JSON (un proxy, una página de error de Cloudflare…) o cortada por el plazo.
      if (ctrl.signal.aborted && !signal?.aborted) throw new SyncApiError('network')
    }
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onAbort)
  }
  if (!quiet || !res.ok) syncLog(`${method} ${path} → ${res.status} en ${Date.now() - started} ms`)
  if (!res.ok) {
    const code = (data as { error?: ApiErrorCode } | null)?.error
    // Un 429 sin JSON no es nuestro límite (que responde `tooMany`): es Cloudflare, que corta el
    // Worker al pasar de 100.000 peticiones al día (error 1027) hasta las 00:00 UTC.
    // Sin JSON, no es nuestro servidor (un proxy, una página de error): `server`, con espera. `badRequest` solo si lo dice
    // él, porque el motor aparta registros por eso (un 4xx cualquiera apartaba la biblioteca entera de uno en uno).
    throw new SyncApiError(code ?? (res.status === 429 ? 'dailyLimit' : 'server'), res.status)
  }
  return data as T
}

export const api = {
  createAccount: (turnstile: string, device: string) => call<AccountCreated>('POST', '/api/account', { turnstile, device }),
  account: () => call<AccountInfo>('GET', '/api/account'),
  devices: () => call<{ devices: DeviceInfo[] }>('GET', '/api/devices'),
  deleteAccount: () => call<{ ok: true }>('DELETE', '/api/account'),
  rotateKey: () => call<AccountCreated>('POST', '/api/account/key'),
  loginWithKey: (key: string, device: string) => call<{ ok: true }>('POST', '/api/login/key', { key, device }),
  createLinkCode: () => call<LinkCode>('POST', '/api/link'),
  loginWithCode: (code: string, device: string) => call<{ ok: true }>('POST', '/api/login/link', { code, device }),
  passkeyRegisterOptions: () => call<{ challengeId: string; options: unknown }>('POST', '/api/passkeys/register/options'),
  passkeyRegister: (challengeId: string, response: unknown, device: string) =>
    call<{ id: string }>('POST', '/api/passkeys/register', { challengeId, response, device }),
  passkeyLoginOptions: () => call<{ challengeId: string; options: unknown }>('POST', '/api/login/passkey/options'),
  passkeyLogin: (challengeId: string, response: unknown, device: string) =>
    call<{ ok: true }>('POST', '/api/login/passkey', { challengeId, response, device }),
  removePasskey: (id: string) => call<{ ok: true }>('DELETE', `/api/passkeys/${encodeURIComponent(id)}`),
  logout: () => call<{ ok: true }>('POST', '/api/logout'),
  removeDevice: (id: string) => call<{ ok: true }>('DELETE', `/api/sessions/${encodeURIComponent(id)}`),
  sync: (req: SyncRequest, signal?: AbortSignal) => call<SyncResponse>('POST', '/api/sync', req, signal),
}

/** Nombre del dispositivo para la lista de dispositivos vinculados («iPhone · Safari»). */
export function deviceName(ua = navigator.userAgent, platform = (navigator as { userAgentData?: { platform?: string } }).userAgentData?.platform): string {
  const touchMac = /Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua) || touchMac
      ? 'iPad'
      : /Android/.test(ua)
        ? /Mobile/.test(ua)
          ? 'Android'
          : 'Tableta Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Macintosh|Mac OS X/.test(ua)
            ? 'Mac'
            : /CrOS/.test(ua)
              ? 'Chromebook'
              : /Linux/.test(ua) || platform === 'Linux'
                ? 'Linux'
                : 'Navegador'
  const browser = /EdgA?\//.test(ua)
    ? 'Edge'
    : /SamsungBrowser\//.test(ua)
      ? 'Samsung Internet'
      : /Firefox\/|FxiOS\//.test(ua)
        ? 'Firefox'
        : /OPR\//.test(ua)
          ? 'Opera'
          : /Chrome\/|CriOS\//.test(ua)
            ? 'Chrome'
            : /Safari\//.test(ua)
              ? 'Safari'
              : ''
  return browser ? `${system} · ${browser}` : system
}
