/**
 * Lo que hace la pantalla «Sincronizar dispositivos»: activar, vincular (con
 * clave, código o passkey), desvincular, borrar los datos del servidor, crear
 * una clave nueva y añadir passkeys. Se carga con esa pantalla.
 */
import { api, deviceName, SyncApiError } from './api'
import { markLost, startLinked, stopLinked } from './engine'
import { isCode, isKey, normalize } from './key'
import { syncLog } from './log'
import type { AccountInfo } from './protocol'
import { limitResetTime, loadSyncState, saveSyncState } from './state'

export { SyncApiError }

/**
 * Para lo que exige estar vinculado: si el servidor ya no reconoce la sesión, este dispositivo pasa a
 * «Desvinculado» en el momento, sin esperar a la siguiente sincronización.
 */
async function linked<T>(request: Promise<T>): Promise<T> {
  try {
    return await request
  } catch (e) {
    if (e instanceof SyncApiError && e.code === 'unauthorized') await markLost()
    throw e
  }
}

/** Huella de la clave (como `AccountInfo.keyId`): el principio de su SHA-256. Sin Web Crypto (http en la red local), nada. */
export async function keyIdOf(key: string): Promise<string | undefined> {
  if (!crypto.subtle) return undefined
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalize(key))))
  return [...digest.slice(0, 6)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Activa la sincronización: crea la cuenta (con el token de Turnstile), sube la biblioteca y devuelve la clave. */
export async function activate(turnstile: string, onCreated?: () => void): Promise<string> {
  const { key } = await api.createAccount(turnstile, deviceName())
  onCreated?.()
  await startLinked({ key, keyId: await keyIdOf(key) })
  return key
}

export type LinkInput = { kind: 'key'; value: string } | { kind: 'code'; value: string }

/** Lo escrito por el usuario: un código de 8 caracteres o una clave de 26 (o nada válido). */
export function parseLinkInput(text: string): LinkInput | null {
  const clean = normalize(text)
  if (isCode(clean)) return { kind: 'code', value: clean }
  if (isKey(clean)) return { kind: 'key', value: clean }
  return null
}

/** El código de un QR de vinculación (`…/vincular#7K2MQ9XF`) o el texto tal cual. */
export function codeFromQr(text: string): string | null {
  const hash = text.includes('#') ? text.slice(text.lastIndexOf('#') + 1) : text
  let decoded: string
  try {
    decoded = decodeURIComponent(hash)
  } catch {
    // Un enlace mal codificado (`%ZZ`): no es un código (antes rompía la pantalla de /vincular).
    return null
  }
  const clean = normalize(decoded)
  return isCode(clean) ? clean : null
}

/** Vincula este dispositivo con la clave o con un código. Los libros de aquí se juntan con los de la cuenta. */
export async function link(input: LinkInput, onLinked?: () => void): Promise<void> {
  if (input.kind === 'key') {
    await api.loginWithKey(input.value, deviceName())
    onLinked?.()
    const key = input.value.match(/.{1,4}/g)!.join('-')
    await startLinked({ key, keyId: await keyIdOf(key) })
  } else {
    await api.loginWithCode(input.value, deviceName())
    onLinked?.()
    await startLinked()
  }
}

/** Entra con una passkey (la que ofrezca el gestor de contraseñas para este dominio). */
export async function linkWithPasskey(onLinked?: () => void): Promise<void> {
  const { startAuthentication } = await import('@simplewebauthn/browser')
  const { challengeId, options } = await api.passkeyLoginOptions()
  const response = await startAuthentication({ optionsJSON: options as never })
  await api.passkeyLogin(challengeId, response, deviceName())
  onLinked?.()
  await startLinked()
}

/** Añade una passkey a la cuenta desde este dispositivo (ya vinculado). */
export async function addPasskey(): Promise<void> {
  const { startRegistration } = await import('@simplewebauthn/browser')
  const { challengeId, options } = await linked(api.passkeyRegisterOptions())
  const response = await startRegistration({ optionsJSON: options as never })
  await linked(api.passkeyRegister(challengeId, response, deviceName()))
}

/** ¿Puede este navegador usar passkeys? */
export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && 'PublicKeyCredential' in window && window.isSecureContext
}

/**
 * Datos de la cuenta para la pantalla. De paso, si otro dispositivo creó una
 * clave nueva, la que guardaba este ya no vale: se olvida.
 */
export async function loadAccount(): Promise<AccountInfo> {
  const info = await linked(api.account())
  const state = await loadSyncState()
  if (state.key && state.keyId && info.keyId !== state.keyId) await saveSyncState({ key: undefined, keyId: undefined })
  return info
}

/** Solo los dispositivos vinculados (la consulta ligera que hace el QR mientras se ve). */
export async function loadDevices() {
  return (await linked(api.devices())).devices
}

export async function rotateKey(): Promise<string> {
  const { key } = await linked(api.rotateKey())
  await saveSyncState({ key, keyId: await keyIdOf(key) })
  return key
}

export async function createLinkCode() {
  return linked(api.createLinkCode())
}

export async function removeDevice(id: string): Promise<void> {
  await linked(api.removeDevice(id))
}

export async function removePasskey(id: string): Promise<void> {
  await linked(api.removePasskey(id))
}

/** Desvincula este dispositivo (con `erase`, borra también sus libros). */
export async function unlink(erase: boolean): Promise<void> {
  syncLog('desvincular: avisar al servidor')
  try {
    await api.logout()
  } catch (e) {
    // Si la sesión ya no existía (por ejemplo, un intento anterior que no terminó en local), da igual.
    if (!(e instanceof SyncApiError && e.code === 'unauthorized')) throw e
  }
  await stopLinked(erase)
}

/** Borra de verdad todo lo del servidor y desvincula todos los dispositivos. Los libros de aquí se quedan. */
export async function deleteServerData(): Promise<void> {
  await linked(api.deleteAccount())
  await stopLinked(false)
}

/** Texto para un error de la API (o de la red). */
export function errorText(e: unknown): string {
  if (e instanceof DOMException && e.name === 'NotAllowedError') return 'Se canceló o el dispositivo no lo permitió.'
  const code = e instanceof SyncApiError ? e.code : 'server'
  switch (code) {
    case 'network':
      return 'No hay conexión. Inténtalo de nuevo cuando la tengas.'
    case 'blocked':
      return 'Otra pestaña de Incipit (o la app instalada) tiene ocupados los datos de este dispositivo. Ciérrala y vuelve a intentarlo; si sigue igual, cierra todas y abre Incipit de nuevo.'
    case 'invalidKey':
      return 'Esa clave no corresponde a ninguna biblioteca.'
    case 'invalidCode':
      return 'Ese código no vale o ha caducado. Pide uno nuevo en el otro dispositivo.'
    case 'tooMany':
      return 'Demasiados intentos seguidos. Espera un minuto.'
    case 'turnstile':
      return 'No se ha podido comprobar que no eres un robot. Inténtalo de nuevo.'
    case 'passkey':
      return 'La passkey no vale para esta biblioteca.'
    case 'unauthorized':
      return 'Este dispositivo ya no está vinculado.'
    case 'quota':
      return 'Tu biblioteca ha llegado al límite por cuenta (20 MB o 20.000 registros).'
    case 'dailyLimit':
      return `El servidor gratuito de Incipit ha llegado a su límite de hoy. Inténtalo a partir de las ${limitResetTime()}.`
    case 'serverFull':
      return 'El servidor de Incipit está lleno y no admite más datos por ahora. Tus libros siguen en este dispositivo.'
    case 'busy':
      return 'El servidor está ocupado. Inténtalo de nuevo en unos segundos.'
    default:
      return 'Algo ha fallado en el servidor. Inténtalo de nuevo en un rato.'
  }
}
