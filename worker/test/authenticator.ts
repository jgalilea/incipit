/**
 * Autenticador WebAuthn por software para las pruebas: una clave ES256 de Web
 * Crypto, `authenticatorData` hecho a mano, `attestationObject` con formato
 * `none` en CBOR y firmas en DER, como un autenticador de verdad.
 */
import { base64url } from '../crypto'

// --- CBOR mínimo (lo justo para claves COSE y el attestationObject) ---

type Cbor = number | string | Uint8Array | Map<number | string, Cbor>

function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n]
  if (n < 0x100) return [(major << 5) | 24, n]
  if (n < 0x10000) return [(major << 5) | 25, n >> 8, n & 0xff]
  return [(major << 5) | 26, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
}

export function cbor(value: Cbor): Uint8Array {
  const out: number[] = []
  const write = (v: Cbor): void => {
    if (typeof v === 'number') out.push(...(v >= 0 ? head(0, v) : head(1, -1 - v)))
    else if (typeof v === 'string') {
      const b = new TextEncoder().encode(v)
      out.push(...head(3, b.length), ...b)
    } else if (v instanceof Uint8Array) out.push(...head(2, v.length), ...v)
    else {
      out.push(...head(5, v.size))
      for (const [k, x] of v) {
        write(k)
        write(x)
      }
    }
  }
  write(value)
  return new Uint8Array(out)
}

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

async function sha256Bytes(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', data))
}

function fromB64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  return Uint8Array.from(b, (c) => c.charCodeAt(0))
}

/** Firma ECDSA de Web Crypto (r‖s) a DER, como la manda un autenticador. */
function derSignature(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array): Uint8Array => {
    let i = 0
    while (i < b.length - 1 && b[i] === 0) i++
    const v = b.slice(i)
    return v[0]! & 0x80 ? concat(new Uint8Array([0]), v) : v
  }
  const r = int(raw.slice(0, 32))
  const s = int(raw.slice(32))
  const body = concat(new Uint8Array([0x02, r.length]), r, new Uint8Array([0x02, s.length]), s)
  return concat(new Uint8Array([0x30, body.length]), body)
}

const FLAG_UP = 0x01
const FLAG_UV = 0x04
const FLAG_AT = 0x40

export class SoftAuthenticator {
  readonly credentialId = crypto.getRandomValues(new Uint8Array(16))
  private keys?: CryptoKeyPair
  /** El `user.id` que guardó al registrarse (lo devuelve como `userHandle`). */
  userHandle?: string
  counter = 0

  get id(): string {
    return base64url(this.credentialId)
  }

  private async keyPair(): Promise<CryptoKeyPair> {
    this.keys ??= (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair
    return this.keys
  }

  private async coseKey(): Promise<Uint8Array> {
    const jwk = (await crypto.subtle.exportKey('jwk', (await this.keyPair()).publicKey)) as JsonWebKey
    return cbor(
      new Map<number, Cbor>([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, fromB64url(jwk.x!)],
        [-3, fromB64url(jwk.y!)],
      ]),
    )
  }

  private async authData(rpId: string, flags: number, attested?: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
    const count = new Uint8Array(4)
    new DataView(count.buffer).setUint32(0, this.counter)
    return concat(await sha256Bytes(new TextEncoder().encode(rpId)), new Uint8Array([flags]), count, attested ?? new Uint8Array())
  }

  /** Respuesta a `navigator.credentials.create()` con las opciones del servidor. */
  async create(options: { challenge: string; rp: { id?: string }; user: { id: string } }, origin: string): Promise<Record<string, unknown>> {
    const rpId = options.rp.id ?? new URL(origin).hostname
    this.userHandle = options.user.id
    const clientData = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin, crossOrigin: false }))
    const idLen = new Uint8Array([this.credentialId.length >> 8, this.credentialId.length & 0xff])
    const attested = concat(new Uint8Array(16), idLen, this.credentialId, await this.coseKey())
    const authData = await this.authData(rpId, FLAG_UP | FLAG_UV | FLAG_AT, attested)
    const attestationObject = cbor(
      new Map<string, Cbor>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', authData],
      ]),
    )
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: base64url(clientData),
        attestationObject: base64url(attestationObject),
        transports: ['internal', 'hybrid'],
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    }
  }

  /**
   * Respuesta a `navigator.credentials.get()`. `tamper` permite falsear el
   * reto, el origen o el rpId para comprobar que el servidor lo rechaza.
   */
  async get(
    options: { challenge: string; rpId?: string },
    origin: string,
    tamper: { challenge?: string; origin?: string; rpId?: string } = {},
  ): Promise<Record<string, unknown>> {
    const rpId = tamper.rpId ?? options.rpId ?? new URL(origin).hostname
    this.counter++
    const clientData = new TextEncoder().encode(
      JSON.stringify({ type: 'webauthn.get', challenge: tamper.challenge ?? options.challenge, origin: tamper.origin ?? origin, crossOrigin: false }),
    )
    const authData = await this.authData(rpId, FLAG_UP | FLAG_UV)
    const signed = concat(authData, await sha256Bytes(clientData))
    const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, (await this.keyPair()).privateKey, signed))
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      response: {
        clientDataJSON: base64url(clientData),
        authenticatorData: base64url(authData),
        signature: base64url(derSignature(raw)),
        ...(this.userHandle ? { userHandle: this.userHandle } : {}),
      },
      clientExtensionResults: {},
      authenticatorAttachment: 'platform',
    }
  }
}
