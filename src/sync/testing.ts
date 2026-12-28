/**
 * Banco de pruebas de la sincronización (solo para las pruebas): varios
 * «dispositivos», cada uno con su IndexedDB, sus cookies y su propio motor,
 * contra el Worker de verdad, en memoria, con el D1 simulado de worker/test.
 *
 * Uso: `setupDevices()` arriba del fichero de pruebas y, en cada prueba,
 * `device('movil')`, `activate(movil)`, `sync(movil)`…
 */
import { afterEach, beforeEach, expect, vi } from 'vitest'

// El Worker y sus ayudas se cargan sin que TypeScript los meta en este proyecto
// (llevan los tipos de Workers, que chocan con los del navegador).
type Handle = (req: Request, env: unknown) => Promise<Response>
const load = (path: string) => import(/* @vite-ignore */ path)
const { handle } = (await load('../../worker/index')) as { handle: Handle }
const { makeEnv } = (await load('../../worker/test/helpers')) as { makeEnv: (o: object) => { env: unknown } }

export const ORIGIN = 'http://localhost:4818'
export const TODAY = '2026-12-23'

type Engine = typeof import('./engine')
type Repo = typeof import('../db/repo')
type DbModule = typeof import('../db/db')
type State = typeof import('./state')
type Api = typeof import('./api')
type Actions = typeof import('./actions')
type Wipe = typeof import('../db/wipe')
type Log = typeof import('./log')
type Duplicates = typeof import('../db/duplicates')
type Enrich = typeof import('../catalog/enrich')
type Queue = typeof import('../import/queue')
type Recountry = typeof import('../import/recountry')
type SettingsModule = typeof import('../db/settings')

export interface Device {
  name: string
  engine: Engine
  repo: Repo
  db: DbModule['db']
  state: State
  api: Api['api']
  actions: Actions
  wipe: Wipe
  log: Log
  duplicates: Duplicates
  /** Las tareas automáticas (con las fuentes simuladas por la prueba que las use). */
  enrich: Enrich
  queue: Queue
  recountry: Recountry
  settings: SettingsModule
  cookies: Map<string, string>
  /** Se ejecuta antes de mandar cada petición (para simular cambios mientras viaja). */
  beforeSend?: (path: string, body: unknown) => Promise<void>
  /** Si devuelve true, la petición falla como cuando Cloudflare corta al Worker por CPU (503 sin JSON). */
  fail?: (path: string, body: unknown) => boolean
}

let env: unknown
let current: Device | null = null
let ip = 1
/** Los dispositivos de la prueba en curso: al acabar, sus reintentos pendientes no pueden saltar en otra. */
let created: Device[] = []

/** El entorno del Worker de la prueba en curso (su D1 simulado, sus límites…). */
export const workerEnv = () => env

/** El dispositivo «en» el que se ejecuta lo que viene (sus peticiones llevan sus cookies). */
export const getCurrent = () => current
export function setCurrent(dev: Device | null): void {
  current = dev
}

/** `fetch` del navegador simulado: va al Worker con las cookies del dispositivo en curso. */
export async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const dev = current
  if (!dev) throw new Error('Ningún dispositivo en curso')
  const path = String(input)
  const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined
  await dev.beforeSend?.(path, body)
  if (dev.fail?.(path, body)) return new Response('<html>Error 1102: Worker exceeded resource limits</html>', { status: 503 })
  const headers = new Headers(init.headers)
  headers.set('CF-Connecting-IP', `198.51.100.${ip}`)
  if (init.method && init.method !== 'GET') headers.set('Origin', ORIGIN)
  if (dev.cookies.size) headers.set('Cookie', [...dev.cookies].map(([k, v]) => `${k}=${v}`).join('; '))
  const res = await handle(new Request(ORIGIN + path, { method: init.method ?? 'GET', headers, body: init.body as BodyInit | undefined }), env)
  for (const c of res.headers.getSetCookie()) {
    const pair = c.split(';')[0]!
    const eq = pair.indexOf('=')
    if (/Max-Age=0\b/.test(c)) dev.cookies.delete(pair.slice(0, eq))
    else dev.cookies.set(pair.slice(0, eq), pair.slice(eq + 1))
  }
  return res
}

/** Un dispositivo nuevo: su propia base (con otro nombre) y su propio motor. */
export async function device(name: string, dbName = `incipit-${name}-${Math.random()}`): Promise<Device> {
  vi.resetModules()
  vi.doMock('../db/db', async (original) => {
    const mod = await original<DbModule>()
    return { ...mod, db: new mod.IncipitDB(dbName) }
  })
  const [engine, repo, dbm, state, apim, actions, wipe, log, duplicates, enrich, queue, recountry, settings] = await Promise.all([
    import('./engine'),
    import('../db/repo'),
    import('../db/db'),
    import('./state'),
    import('./api'),
    import('./actions'),
    import('../db/wipe'),
    import('./log'),
    import('../db/duplicates'),
    import('../catalog/enrich'),
    import('../import/queue'),
    import('../import/recountry'),
    import('../db/settings'),
  ])
  vi.doUnmock('../db/db')
  const dev: Device = { name, engine, repo, db: dbm.db, state, api: apim.api, actions, wipe, log, duplicates, enrich, queue, recountry, settings, cookies: new Map() }
  created.push(dev)
  return dev
}

/** Como cerrar la app y volver a abrirla: los mismos datos y cookies, con el motor recién cargado. */
export async function restart(dev: Device): Promise<Device> {
  const dbName = dev.db.name
  dev.db.close()
  return { ...(await device(dev.name, dbName)), cookies: dev.cookies }
}

/** Ejecuta algo «en» un dispositivo (sus peticiones llevan sus cookies). */
export async function on<T>(dev: Device, fn: () => Promise<T>): Promise<T> {
  current = dev
  try {
    return await fn()
  } finally {
    current = null
  }
}

/**
 * Aplaza sin fecha lo que el motor tenga programado (tras un corte, el reintento a los 15 s). El `fetch`
 * simulado va con las cookies del dispositivo en curso: en una máquina lenta, el reintento de uno saltaba
 * cuando la prueba ya iba por otro y parecía cosa de este.
 */
export const silence = (dev: Device) => dev.engine.scheduleSync(2 ** 31 - 1)

/** Cuántas sincronizaciones han empezado en el dispositivo (según su registro). */
export const runs = (dev: Device) => dev.log.getSyncLog().filter((l) => l.includes('sincronización: empieza')).length

/** Arranca el motor en segundo plano (`initSync`) y espera a que termine su primera sincronización. */
export async function start(dev: Device): Promise<void> {
  current = dev
  const before = runs(dev)
  await dev.engine.initSync()
  if ((await dev.state.loadSyncState()).linked) {
    await vi.waitFor(() => expect(runs(dev)).toBeGreaterThan(before))
    await vi.waitFor(() => expect(['idle', 'error', 'offline']).toContain(dev.state.getSyncStatus().phase))
  }
}

export const sync = (dev: Device) => on(dev, () => dev.engine.syncNow())
export const live = async (dev: Device) => (await dev.db.books.toArray()).filter((b) => !b.deleted)
export const titles = async (dev: Device) => (await live(dev)).map((b) => b.title).sort()
export const dirtyCount = async (dev: Device) =>
  (await dev.db.books.where('dirty').equals(1).count()) +
  (await dev.db.readings.where('dirty').equals(1).count()) +
  (await dev.db.settings.where('dirty').equals(1).count())

/** Activa la sincronización en `dev` (crea la cuenta) y devuelve la clave. */
export async function activate(dev: Device): Promise<string> {
  return on(dev, async () => {
    const { key } = await dev.api.createAccount('token', dev.name)
    await dev.engine.startLinked({ key, keyId: await dev.actions.keyIdOf(key) })
    return key
  })
}

export async function linkWithKey(dev: Device, key: string): Promise<void> {
  await on(dev, async () => {
    await dev.api.loginWithKey(key, dev.name)
    await dev.engine.startLinked({ key, keyId: await dev.actions.keyIdOf(key) })
  })
}

/**
 * Una ventana de navegador simulada para `initSync`: la pestaña se ve (o no),
 * el foco va y viene, hay cookies; los avisos se disparan a mano.
 */
export function browserWindow(opts: { cookie?: string } = {}) {
  const win = {
    focused: false,
    visibilityState: 'visible' as DocumentVisibilityState,
    cookie: opts.cookie ?? '',
    onDocument: {} as Record<string, () => void>,
    onWindow: {} as Record<string, (e: Event) => void>,
  }
  vi.stubGlobal('document', {
    get visibilityState() {
      return win.visibilityState
    },
    get cookie() {
      return win.cookie
    },
    hasFocus: () => win.focused,
    addEventListener: (type: string, fn: () => void) => void (win.onDocument[type] = fn),
  })
  vi.stubGlobal('addEventListener', (type: string, fn: (e: Event) => void) => void (win.onWindow[type] = fn))
  return win
}

/** Cada prueba con un Worker nuevo (D1 vacío) y el `fetch` simulado. */
export function setupDevices(): void {
  beforeEach(() => {
    env = makeEnv({ TURNSTILE_SECRET: 'local-bypass' }).env
    ip++
    current = null
    vi.stubGlobal('fetch', fakeFetch)
  })
  afterEach(() => {
    vi.useRealTimers()
    created.forEach(silence)
    created = []
    vi.unstubAllGlobals()
    current = null
  })
}
