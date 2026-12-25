/**
 * Contrato entre la app y el Worker (docs/v2/sincronizacion.md §4 y §6).
 * Lo importan los dos lados: si cambia, cambia para ambos a la vez.
 */
import type { SyncRecord } from './merge'

export type RecordKind = 'book' | 'reading' | 'settings'
export const RECORD_KINDS: readonly RecordKind[] = ['book', 'reading', 'settings']

export interface WireRecord {
  kind: RecordKind
  id: string
  /** El registro entero, con sus relojes y sin `dirty`. */
  data: SyncRecord
}

export interface SyncRequest {
  cursor: number
  changes: WireRecord[]
}

export interface SyncResponse {
  cursor: number
  changes: WireRecord[]
  /** Quedan más cambios en el servidor: hay que volver a pedir. */
  more: boolean
}

/** Límites que el servidor hace cumplir (y que el cliente respeta para no chocar con ellos). */
export const LIMITS = {
  /**
   * Registros por subida. Con `requestBytes`, acota lo que cuesta una petición:
   * el Worker tiene 10 ms de CPU en el plan gratuito y lo más caro es fundir
   * registros (worker/cpu.test.ts comprueba el peor caso que se admite).
   */
  pushBatch: 150,
  /** Registros por bajada. */
  pullBatch: 500,
  /**
   * Tamaño máximo del cuerpo de una petición. El cliente sube lotes de 64 KB;
   * lo que pase de aquí recibe `tooLarge` y el cliente lo parte.
   */
  requestBytes: 96_000,
  /** Tamaño máximo de un registro en JSON. */
  recordBytes: 64_000,
  /** Registros por cuenta. */
  recordsPerUser: 20_000,
  /**
   * Lo que pueden ocupar los registros de una cuenta (su JSON, en caracteres).
   * Es un límite técnico: una biblioteca de 1.000 libros ocupa menos de 1 MB.
   */
  bytesPerUser: 20_000_000,
  /** Longitud máxima de un id. */
  idLength: 64,
} as const

/** Respuesta de error de la API: `{ error: código }` con su estado HTTP. */
export type ApiErrorCode =
  | 'unauthorized'
  | 'badRequest'
  | 'badOrigin'
  | 'tooLarge'
  | 'tooMany'
  | 'quota'
  | 'turnstile'
  | 'invalidKey'
  | 'invalidCode'
  | 'passkey'
  | 'notFound'
  | 'server'
  /** D1 llegó a su límite diario de filas (plan gratuito): hasta las 00:00 UTC. */
  | 'dailyLimit'
  /** La base de datos del servidor está llena. */
  | 'serverFull'
  /** D1 está ocupada o reiniciándose: se reintenta enseguida. */
  | 'busy'
  /** Workers AI gastó su cupo gratuito del día (traducir). */
  | 'aiLimit'

export interface AccountCreated {
  /** La clave en grupos de 4 (`K7QF-2M9X-…`). Solo se ve aquí. */
  key: string
}

export interface DeviceInfo {
  id: string
  device: string
  createdAt: number
  lastSeen: number
  current: boolean
}

export interface PasskeyInfo {
  id: string
  device: string
  createdAt: number
  lastUsed: number | null
}

export interface AccountInfo {
  createdAt: number
  /**
   * Huella de la clave actual: los 12 primeros caracteres hexadecimales (en
   * minúsculas) del SHA-256 de la clave normalizada (`normalize`, sin guiones).
   * Un dispositivo que guardó la clave sabe así si sigue valiendo después de que
   * otro cree una nueva.
   */
  keyId: string
  devices: DeviceInfo[]
  passkeys: PasskeyInfo[]
  records: number
}

/** Un código de vinculación vale 10 minutos. */
export const LINK_CODE_TTL = 10 * 60 * 1000

export interface LinkCode {
  /** 8 caracteres en base32 de Crockford, en dos grupos (`7K2M-Q9XF`). */
  code: string
  expiresAt: number
}
