/**
 * Passkeys (docs/v2/sincronizacion.md §5): se añaden desde un dispositivo ya
 * vinculado y sirven para entrar en otro sin escribir nada. Credenciales
 * detectables, sin atestación, `rpID` = el dominio de la app. Verificación con
 * @simplewebauthn/server.
 *
 * Retos en D1: 5 minutos y un solo uso. El id del reto es el propio reto (en
 * base64url): se devuelve con las opciones como `challengeId` y el cliente lo
 * reenvía con la respuesta del autenticador.
 */
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server'
import { base64url } from './crypto'
import { ApiError, json, readJson, shortText } from './http'
import { type Ctx, DEVICE_LENGTH, limitAuth, newSession, requireSession } from './session'

/** Un reto vale 5 minutos. */
export const CHALLENGE_TTL = 5 * 60 * 1000
const RP_NAME = 'Incipit'
/** Nombre de la cuenta en el gestor de contraseñas: anónimo, como la cuenta. */
const USER_NAME = 'Biblioteca de Incipit'

type ChallengeKind = 'register' | 'login'

/** `user.id` de WebAuthn: el id interno del usuario (aleatorio, sin datos personales). */
function webauthnUserId(userId: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(userId)
}

function parseTransports(text: string | null): string[] | undefined {
  if (!text) return undefined
  try {
    const list: unknown = JSON.parse(text)
    return Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string') : undefined
  } catch {
    return undefined
  }
}

/** Guarda un reto nuevo (y, de paso, borra los caducados). */
async function storeChallenge(ctx: Ctx, challenge: string, kind: ChallengeKind, userId: string | null): Promise<void> {
  const db = ctx.env.DB
  await db.batch([
    db.prepare(`DELETE FROM challenges WHERE expires_at < ?1`).bind(ctx.now),
    db.prepare(`INSERT INTO challenges (id, user_id, kind, expires_at) VALUES (?1, ?2, ?3, ?4)`).bind(challenge, userId, kind, ctx.now + CHALLENGE_TTL),
  ])
}

/** Gasta un reto: se borra al leerlo, así que sirve una sola vez aunque la verificación falle. */
async function consumeChallenge(ctx: Ctx, id: unknown, kind: ChallengeKind, userId: string | null, status: number): Promise<string> {
  if (typeof id !== 'string' || !id || id.length > 128) throw new ApiError('passkey', status)
  const row = await ctx.env.DB.prepare(`DELETE FROM challenges WHERE id = ?1 RETURNING user_id, kind, expires_at`)
    .bind(id)
    .first<{ user_id: string | null; kind: string; expires_at: number }>()
  if (!row || row.kind !== kind || row.expires_at < ctx.now || (row.user_id ?? null) !== userId) throw new ApiError('passkey', status)
  return id
}

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** `POST /api/passkeys/register/options` (con sesión): opciones para crear una passkey. */
export async function registerOptions(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const { results } = await ctx.env.DB.prepare(`SELECT id, transports FROM passkeys WHERE user_id = ?1`)
    .bind(session.userId)
    .all<{ id: string; transports: string | null }>()
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID: ctx.url.hostname,
    userName: USER_NAME,
    userDisplayName: USER_NAME,
    userID: webauthnUserId(session.userId),
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    attestationType: 'none',
    // El mismo gestor no guarda dos passkeys de la misma cuenta.
    excludeCredentials: results.map((p) => ({ id: p.id, transports: parseTransports(p.transports) })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
  })
  await storeChallenge(ctx, options.challenge, 'register', session.userId)
  return json({ challengeId: options.challenge, options })
}

/** `POST /api/passkeys/register` `{ challengeId, response, device }` (con sesión): guarda la passkey. */
export async function register(ctx: Ctx): Promise<Response> {
  const session = await requireSession(ctx)
  const body = await readJson(ctx.request)
  const challenge = await consumeChallenge(ctx, body.challengeId, 'register', session.userId, 400)
  if (!isObject(body.response)) throw new ApiError('passkey')
  let info
  try {
    const result = await verifyRegistrationResponse({
      response: body.response as unknown as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: ctx.url.origin,
      expectedRPID: ctx.url.hostname,
      requireUserVerification: false,
    })
    if (!result.verified) throw new Error('passkey no verificada')
    info = result.registrationInfo
  } catch {
    throw new ApiError('passkey')
  }
  const { credential } = info
  const key = credential.publicKey
  const transports = credential.transports?.length ? JSON.stringify(credential.transports) : null
  try {
    await ctx.env.DB.prepare(
      `INSERT INTO passkeys (id, user_id, public_key, counter, transports, device, created_at, last_used) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL)`,
    )
      .bind(
        credential.id,
        session.userId,
        key.buffer.slice(key.byteOffset, key.byteOffset + key.byteLength),
        credential.counter,
        transports,
        shortText(body.device, DEVICE_LENGTH),
        ctx.now,
      )
      .run()
  } catch {
    // La misma credencial ya estaba guardada.
    throw new ApiError('passkey')
  }
  return json({ id: credential.id })
}

/** `POST /api/login/passkey/options` (sin sesión): opciones para entrar con una passkey detectable. */
export async function loginOptions(ctx: Ctx): Promise<Response> {
  await limitAuth(ctx)
  const options = await generateAuthenticationOptions({
    rpID: ctx.url.hostname,
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    userVerification: 'preferred',
    // Sin lista: el gestor de contraseñas ofrece las passkeys que tenga para este dominio.
    allowCredentials: [],
  })
  await storeChallenge(ctx, options.challenge, 'login', null)
  return json({ challengeId: options.challenge, options })
}

/** `POST /api/login/passkey` `{ challengeId, response, device }` (sin sesión): entra y abre sesión. */
export async function login(ctx: Ctx): Promise<Response> {
  await limitAuth(ctx)
  const body = await readJson(ctx.request)
  const challenge = await consumeChallenge(ctx, body.challengeId, 'login', null, 401)
  const response = body.response
  if (!isObject(response) || typeof response.id !== 'string' || response.id.length > 1024 || !isObject(response.response)) {
    throw new ApiError('passkey', 401)
  }
  const db = ctx.env.DB
  const row = await db
    .prepare(`SELECT id, user_id, public_key, counter, transports FROM passkeys WHERE id = ?1`)
    .bind(response.id)
    .first<{ id: string; user_id: string; public_key: ArrayBuffer | number[]; counter: number; transports: string | null }>()
  if (!row) throw new ApiError('passkey', 401)
  // Si el autenticador devuelve el usuario, tiene que ser el dueño de la credencial.
  const handle = response.response.userHandle
  if (typeof handle === 'string' && handle && handle !== base64url(webauthnUserId(row.user_id))) throw new ApiError('passkey', 401)
  let newCounter: number
  try {
    const result = await verifyAuthenticationResponse({
      response: response as unknown as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: ctx.url.origin,
      expectedRPID: ctx.url.hostname,
      credential: {
        id: row.id,
        publicKey: new Uint8Array(row.public_key),
        counter: row.counter,
        transports: parseTransports(row.transports),
      },
      requireUserVerification: false,
    })
    if (!result.verified) throw new Error('passkey no verificada')
    newCounter = result.authenticationInfo.newCounter
  } catch {
    throw new ApiError('passkey', 401)
  }
  await db.batch([
    db.prepare(`UPDATE passkeys SET counter = ?3, last_used = ?4 WHERE id = ?1 AND user_id = ?2`).bind(row.id, row.user_id, newCounter, ctx.now),
    await newSession(ctx, row.user_id, shortText(body.device, DEVICE_LENGTH)),
  ])
  return json({ ok: true })
}

/** `DELETE /api/passkeys/:id` (con sesión): quita una passkey de la cuenta. */
export async function removePasskey(ctx: Ctx, id: string): Promise<Response> {
  const session = await requireSession(ctx)
  const res = await ctx.env.DB.prepare(`DELETE FROM passkeys WHERE id = ?1 AND user_id = ?2`).bind(id, session.userId).run()
  if (!res.meta.changes) throw new ApiError('notFound')
  return json({ ok: true })
}
