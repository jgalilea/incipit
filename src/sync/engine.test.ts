/**
 * El motor de sincronización de punta a punta: varios «dispositivos» (cada uno
 * con su IndexedDB y sus cookies) contra el Worker de verdad, en memoria, con
 * el D1 simulado de worker/test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// El Worker y sus ayudas se cargan sin que TypeScript los meta en este proyecto
// (llevan los tipos de Workers, que chocan con los del navegador).
type Handle = (req: Request, env: unknown) => Promise<Response>
const load = (path: string) => import(/* @vite-ignore */ path)
const { handle } = (await load('../../worker/index')) as { handle: Handle }
const { makeEnv } = (await load('../../worker/test/helpers')) as { makeEnv: (o: object) => { env: unknown } }

const ORIGIN = 'http://localhost:4818'
const TODAY = '2026-12-23'

type Engine = typeof import('./engine')
type Repo = typeof import('../db/repo')
type DbModule = typeof import('../db/db')
type State = typeof import('./state')
type Api = typeof import('./api')

interface Device {
  name: string
  engine: Engine
  repo: Repo
  db: DbModule['db']
  state: State
  api: Api['api']
  cookies: Map<string, string>
  /** Se ejecuta antes de mandar cada petición (para simular cambios mientras viaja). */
  beforeSend?: (path: string, body: unknown) => Promise<void>
  /** Si devuelve true, la petición falla como cuando Cloudflare corta al Worker por CPU (503 sin JSON). */
  fail?: (path: string, body: unknown) => boolean
}

let env: unknown
let current: Device | null = null
let ip = 1

/** `fetch` del navegador simulado: va al Worker con las cookies del dispositivo en curso. */
async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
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
async function device(name: string): Promise<Device> {
  vi.resetModules()
  vi.doMock('../db/db', async (original) => {
    const mod = await original<DbModule>()
    return { ...mod, db: new mod.IncipitDB(`incipit-${name}-${Math.random()}`) }
  })
  const [engine, repo, dbm, state, apim] = await Promise.all([
    import('./engine'),
    import('../db/repo'),
    import('../db/db'),
    import('./state'),
    import('./api'),
  ])
  vi.doUnmock('../db/db')
  return { name, engine, repo, db: dbm.db, state, api: apim.api, cookies: new Map() }
}

/** Ejecuta algo «en» un dispositivo (sus peticiones llevan sus cookies). */
async function on<T>(dev: Device, fn: () => Promise<T>): Promise<T> {
  current = dev
  try {
    return await fn()
  } finally {
    current = null
  }
}

const sync = (dev: Device) => on(dev, () => dev.engine.syncNow())
const live = async (dev: Device) => (await dev.db.books.toArray()).filter((b) => !b.deleted)
const titles = async (dev: Device) => (await live(dev)).map((b) => b.title).sort()

/**
 * Una ventana de navegador de escritorio simulada para `initSync`: la pestaña
 * se ve (o no) y el foco va y viene; los avisos se disparan a mano.
 */
function desktopWindow() {
  const win = {
    focused: false,
    visibilityState: 'visible' as DocumentVisibilityState,
    onDocument: {} as Record<string, () => void>,
    onWindow: {} as Record<string, (e: Event) => void>,
  }
  vi.stubGlobal('document', {
    get visibilityState() {
      return win.visibilityState
    },
    cookie: '',
    hasFocus: () => win.focused,
    addEventListener: (type: string, fn: () => void) => void (win.onDocument[type] = fn),
  })
  vi.stubGlobal('addEventListener', (type: string, fn: (e: Event) => void) => void (win.onWindow[type] = fn))
  return win
}

/** Activa la sincronización en `dev` (crea la cuenta) y devuelve la clave. */
async function activate(dev: Device): Promise<string> {
  return on(dev, async () => {
    const { key } = await dev.api.createAccount('token', dev.name)
    await dev.engine.startLinked({ key })
    return key
  })
}

async function linkWithKey(dev: Device, key: string): Promise<void> {
  await on(dev, async () => {
    await dev.api.loginWithKey(key, dev.name)
    await dev.engine.startLinked({ key })
  })
}

beforeEach(() => {
  env = makeEnv({ TURNSTILE_SECRET: 'local-bypass' }).env
  ip++
  vi.stubGlobal('fetch', fakeFetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('motor de sincronización', () => {
  it('activar sube la biblioteca y vincular otro dispositivo junta las dos', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await movil.repo.addBook({ title: 'Hyperion', authors: ['Dan Simmons'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    expect(await movil.db.books.where('dirty').equals(1).count()).toBe(0)
    expect(movil.engine).toBeDefined()

    const tableta = await device('tableta')
    await tableta.repo.addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'read', TODAY)
    await linkWithKey(tableta, key)
    expect(await titles(tableta)).toEqual(['Dune', 'Hyperion', 'Nada'])
    // La lectura en curso de Dune también llegó.
    const dune = (await live(tableta)).find((b) => b.title === 'Dune')!
    expect((await tableta.db.readings.where('bookId').equals(dune.id).toArray()).map((r) => r.result)).toEqual(['ongoing'])

    await sync(movil)
    expect(await titles(movil)).toEqual(['Dune', 'Hyperion', 'Nada'])
    expect((await movil.state.loadSyncState()).lastSync).toBeGreaterThan(0)
  })

  it('cambios en campos distintos del mismo libro, hechos a la vez, se conservan los dos', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)

    // Sin sincronizar entre medias: el móvil pone la nota y la tableta las notas.
    await movil.repo.updateBook(b.id, { rating: 9 })
    await tableta.repo.updateBook(b.id, { notes: 'Releer el apéndice' })
    await sync(movil)
    await sync(tableta)
    await sync(movil)
    for (const dev of [movil, tableta]) {
      const got = (await dev.db.books.get(b.id))!
      expect(got).toMatchObject({ rating: 9, notes: 'Releer el apéndice' })
      expect(got.dirty).toBe(0)
    }
  })

  it('el mismo campo cambiado en los dos: gana el último cambio', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await movil.repo.updateBook(b.id, { rating: 6 })
    await new Promise((r) => setTimeout(r, 5))
    await tableta.repo.updateBook(b.id, { rating: 8 })
    await sync(tableta)
    await sync(movil)
    expect((await movil.db.books.get(b.id))!.rating).toBe(8)
    await sync(tableta)
    expect((await tableta.db.books.get(b.id))!.rating).toBe(8)
  })

  it('borrar un libro en un dispositivo lo borra en el otro', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'read', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await movil.repo.deleteBook(b.id)
    await sync(movil)
    await sync(tableta)
    expect(await live(tableta)).toEqual([])
    expect((await tableta.db.readings.toArray()).every((r) => r.deleted === 1)).toBe(true)
  })

  it('el mismo libro importado en los dos dispositivos se funde en uno, en los dos igual', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'goodreads', goodreadsIds: ['123'], addedAt: '2020-01-01' }, 'read', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await tableta.repo.addBook(
      { title: 'Dune', authors: ['Frank Herbert'], source: 'goodreads', goodreadsIds: ['123'], addedAt: '2020-01-01', notes: 'De la tableta' },
      'read',
      TODAY,
    )
    await linkWithKey(tableta, key)
    await sync(movil)
    await sync(tableta)
    const [a] = await live(movil)
    const [t] = await live(tableta)
    expect((await live(movil)).length).toBe(1)
    expect((await live(tableta)).length).toBe(1)
    expect(a!.id).toBe(t!.id)
    expect(t!.notes).toBe('De la tableta')
    // Las dos lecturas terminadas quedan en el libro que se queda.
    const lecturas = (await tableta.db.readings.where('bookId').equals(t!.id).toArray()).filter((r) => !r.deleted)
    expect(lecturas).toHaveLength(2)
  })

  it('dos lecturas abiertas del mismo libro (una en cada dispositivo) se juntan en una', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await movil.repo.setStatus(b.id, 'reading', '2026-12-20')
    await movil.repo.setProgress(b.id, 0.1, '2026-12-20')
    await tableta.repo.setStatus(b.id, 'reading', '2026-12-22')
    await tableta.repo.setProgress(b.id, 0.3, '2026-12-22')
    await sync(movil)
    await sync(tableta)
    await sync(movil)
    for (const dev of [movil, tableta]) {
      const open = (await dev.db.readings.where('bookId').equals(b.id).toArray()).filter((r) => !r.deleted && r.result === 'ongoing')
      expect(open).toHaveLength(1)
      expect(open[0]!.start).toBe('2026-12-20')
      expect(open[0]!.progress.map((p) => p.fraction)).toEqual([0.1, 0.3])
      expect((await dev.db.books.get(b.id))!.status).toBe('reading')
    }
  })

  it('un cambio hecho mientras viaja la subida no se pierde: sigue pendiente y sube después', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    await activate(movil)
    await movil.repo.updateBook(b.id, { rating: 5 })
    let once = true
    movil.beforeSend = async (path) => {
      if (path === '/api/sync' && once) {
        once = false
        await movil.repo.updateBook(b.id, { notes: 'Escrito mientras subía' })
      }
    }
    await sync(movil)
    movil.beforeSend = undefined
    const got = (await movil.db.books.get(b.id))!
    expect(got).toMatchObject({ rating: 5, notes: 'Escrito mientras subía', dirty: 0 })
    // Y el servidor lo tiene: otro dispositivo lo recibe.
    const tableta = await device('tableta')
    await on(movil, async () => {
      const { code } = await movil.api.createLinkCode()
      await on(tableta, async () => {
        await tableta.api.loginWithCode(code, 'tableta')
        await tableta.engine.startLinked()
      })
    })
    expect((await tableta.db.books.get(b.id))!).toMatchObject({ rating: 5, notes: 'Escrito mientras subía' })
  })

  it('los ajustes viajan', async () => {
    const movil = await device('movil')
    await movil.db.settings.put({ id: 'settings', updatedAt: Date.now(), deleted: 0, accent: 'green', theme: 'dark', defaultUnit: 'pages', editionCountry: 'ES' })
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect(await tableta.db.settings.get('settings')).toMatchObject({ accent: 'green', theme: 'dark', defaultUnit: 'pages' })
  })

  it('bajar más de una página (500 registros) en varias vueltas', async () => {
    const movil = await device('movil')
    await movil.db.books.bulkPut(
      Array.from({ length: 520 }, (_, i) => ({
        id: `b${i}`,
        updatedAt: Date.now(),
        deleted: 0 as const,
        title: `Libro ${i}`,
        authors: ['Autor'],
        status: 'toRead' as const,
        rating: 0,
        notes: '',
        progressUnit: null,
        addedAt: TODAY,
        source: 'manual' as const,
        editionPinned: false,
        language: 'es' as const,
      })),
    )
    const key = await activate(movil)
    expect(await movil.db.books.where('dirty').equals(1).count()).toBe(0)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect(await tableta.db.books.count()).toBe(520)
  })

  it('un registro demasiado grande se aparta y lo demás se sincroniza', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Enorme', authors: ['X'], source: 'manual', notes: 'x'.repeat(70_000) }, 'toRead', TODAY)
    await movil.repo.addBook({ title: 'Normal', authors: ['Y'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    const { getSyncStatus } = movil.state
    expect(getSyncStatus()).toMatchObject({ phase: 'error', error: 'tooLarge' })
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect(await titles(tableta)).toEqual(['Normal'])
  })

  it('si lo desvinculan desde otro dispositivo, deja de sincronizar y olvida la clave', async () => {
    const movil = await device('movil')
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await on(movil, async () => {
      const info = await movil.api.account()
      const other = info.devices.find((d) => !d.current)!
      await movil.api.removeDevice(other.id)
    })
    await tableta.repo.addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'toRead', TODAY)
    await sync(tableta)
    const state = await tableta.state.loadSyncState()
    expect(state).toMatchObject({ linked: false, lost: true })
    expect(state.key).toBeUndefined()
    expect(tableta.state.getSyncStatus().phase).toBe('lost')
    // Sus libros siguen ahí.
    expect(await titles(tableta)).toEqual(['Nada'])
  })

  it('desvincular y borrar los libros de este dispositivo', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await activate(movil)
    await on(movil, () => movil.api.logout())
    await movil.engine.stopLinked(true)
    expect(await movil.db.books.count()).toBe(0)
    expect(await movil.db.readings.count()).toBe(0)
    expect((await movil.state.loadSyncState()).linked).toBe(false)
  })

  it('una sincronización que estaba en marcha al desvincular no escribe nada después', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    await activate(movil)
    await movil.repo.updateBook(b.id, { rating: 5 })
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    movil.beforeSend = async (path) => {
      if (path === '/api/sync') await gate
    }
    current = movil
    const inFlight = movil.engine.syncNow()
    await new Promise((r) => setTimeout(r, 20))
    expect(movil.state.getSyncStatus().phase).toBe('syncing')
    // El usuario desvincula mientras la petición viaja.
    await movil.engine.stopLinked(false)
    release()
    await inFlight
    current = null
    expect(await movil.state.loadSyncState()).toEqual({ linked: false, cursor: 0 })
    expect(movil.state.getSyncStatus().phase).toBe('off')
  })

  it('vincular otra vez no espera a una sincronización de antes que se quedó colgada', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    await movil.repo.addBook({ title: 'Nada', authors: ['Carmen Laforet'], source: 'manual' }, 'toRead', TODAY)
    // La primera petición de sync no vuelve nunca (como con la pestaña congelada).
    let calls = 0
    movil.beforeSend = (path) => (path === '/api/sync' && ++calls === 1 ? new Promise<void>(() => undefined) : Promise.resolve())
    current = movil
    void movil.engine.syncNow()
    await new Promise((r) => setTimeout(r, 20))
    await movil.engine.stopLinked(false)
    await movil.api.loginWithKey(key, 'movil')
    await movil.engine.startLinked({ key })
    current = null
    expect(movil.state.getSyncStatus().phase).toBe('idle')
    expect(await movil.db.books.where('dirty').equals(1).count()).toBe(0)
  })

  it('si el servidor falla con un lote grande (se pasó de CPU), lo parte en vez de repetirlo', async () => {
    const movil = await device('movil')
    for (let i = 0; i < 60; i++) await movil.repo.addBook({ title: `Libro ${i}`, authors: ['Autora'], source: 'manual' }, 'toRead', TODAY)
    const sizes: number[] = []
    movil.fail = (path, body) => {
      if (path !== '/api/sync') return false
      const n = (body as { changes: unknown[] }).changes.length
      sizes.push(n)
      return n > 20
    }
    const key = await activate(movil)
    expect(movil.state.getSyncStatus().phase).toBe('idle')
    expect(sizes[0]).toBe(60)
    expect(sizes.some((n) => n > 0 && n <= 20)).toBe(true)
    expect(await movil.db.books.where('dirty').equals(1).count()).toBe(0)
    movil.fail = undefined
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect(await tableta.db.books.count()).toBe(60)
  })

  it('límite diario del servidor: lo dice y no reintenta hasta que se reinicia (00:00 UTC)', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    await activate(movil)
    await movil.repo.updateBook(b.id, { rating: 9 })
    // Lo que responde el Worker cuando D1 se queda sin cuota del día.
    let calls = 0
    const realFetch = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== '/api/sync') return realFetch(input, init)
      calls++
      return new Response(JSON.stringify({ error: 'dailyLimit' }), { status: 503 })
    })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      current = movil
      await movil.engine.syncNow()
      expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'dailyLimit' })
      // El cambio sigue pendiente en el dispositivo.
      expect((await movil.db.books.get(b.id))!.dirty).toBe(1)
      // Ningún reintento en la hora siguiente (la medianoche UTC queda más lejos o justo después).
      const reset = movil.state.nextLimitReset()
      const before = calls
      await vi.advanceTimersByTimeAsync(Math.min(3_600_000, reset - Date.now() - 1000))
      expect(calls).toBe(before)
    } finally {
      vi.useRealTimers()
      current = null
    }
  })

  it('mira los cambios de los otros: al volver a la ventana, cada minuto con foco y cada 5 sin él', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    const key = await activate(movil)
    const portatil = await device('portatil')
    await linkWithKey(portatil, key)
    let calls = 0
    portatil.beforeSend = async (path) => void (path === '/api/sync' && calls++)
    const rating = async () => (await portatil.db.books.get(b.id))!.rating
    const change = async (r: number) => {
      await movil.repo.updateBook(b.id, { rating: r })
      await sync(movil)
      current = portatil
    }

    const win = desktopWindow()
    const { onDocument, onWindow } = win
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const idle = () => vi.waitFor(() => expect(portatil.state.getSyncStatus().phase).toBe('idle'))
    try {
      current = portatil
      await portatil.engine.initSync()
      await vi.waitFor(() => expect(calls).toBe(1))
      await idle()

      // Sin foco (se usa el móvil, el portátil solo se ve): cada 5 minutos.
      await change(7)
      await vi.advanceTimersByTimeAsync(4 * 60_000)
      expect(calls).toBe(1)
      await vi.advanceTimersByTimeAsync(60_000)
      await vi.waitFor(async () => expect(await rating()).toBe(7))
      await idle()

      // Al volver a la ventana (el foco), enseguida.
      await change(8)
      await vi.advanceTimersByTimeAsync(3_000)
      win.focused = true
      onWindow.focus!(new Event('focus'))
      await vi.waitFor(async () => expect(await rating()).toBe(8))
      await idle()
      // «Visible» justo después del foco (llegan juntos): no se repite.
      const before = calls
      onDocument.visibilitychange!()
      await vi.advanceTimersByTimeAsync(0)
      expect(calls).toBe(before)

      // Con foco: cada minuto (se comprueba cada 15 s, así que entre 60 y 75 s).
      await change(9)
      await vi.advanceTimersByTimeAsync(45_000)
      expect(await rating()).toBe(8)
      await vi.advanceTimersByTimeAsync(30_000)
      await vi.waitFor(async () => expect(await rating()).toBe(9))
      await idle()

      // Pestaña oculta: no mira; al volver a verla, sí.
      await change(10)
      win.visibilityState = 'hidden'
      await vi.advanceTimersByTimeAsync(10 * 60_000)
      expect(await rating()).toBe(9)
      win.visibilityState = 'visible'
      onDocument.visibilitychange!()
      await vi.waitFor(async () => expect(await rating()).toBe(10))
    } finally {
      vi.useRealTimers()
      current = null
    }
  })

  it('lo de siempre: cambias algo en uno y, al rato, abres el otro (aunque su última sincronización fallara sin red)', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    const key = await activate(movil)
    const portatil = await device('portatil')
    await linkWithKey(portatil, key)
    let offline = false
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (offline && current === portatil) throw new TypeError('Failed to fetch')
      return fakeFetch(input, init)
    })
    const win = desktopWindow()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const status = () => portatil.state.getSyncStatus()
    try {
      current = portatil
      await portatil.engine.initSync()
      await vi.waitFor(() => expect(status().phase).toBe('idle'))

      // El portátil se queda sin red un rato: varios fallos seguidos y el próximo reintento, a 5 minutos.
      offline = true
      for (let i = 0; i < 5; i++) await portatil.engine.syncNow({ force: true })
      expect(status()).toMatchObject({ phase: 'offline', error: 'network' })
      win.visibilityState = 'hidden'
      win.onDocument.visibilitychange!()

      // Mientras, en el móvil se termina el libro. (El `document` simulado es de los dos: el móvil sube a mano.)
      await movil.repo.updateBook(b.id, { rating: 9 })
      await on(movil, () => movil.engine.syncNow({ force: true }))
      expect(await movil.db.books.where('dirty').equals(1).count()).toBe(0)
      current = portatil
      await vi.advanceTimersByTimeAsync(60_000)
      offline = false

      // Al rato vuelve al portátil (sin que haya llegado el aviso de «conexión recuperada»): mira enseguida.
      win.visibilityState = 'visible'
      win.onDocument.visibilitychange!()
      await vi.waitFor(async () => expect((await portatil.db.books.get(b.id))!.rating).toBe(9))
      await vi.waitFor(() => expect(status().phase).toBe('idle'))
    } finally {
      vi.useRealTimers()
      current = null
    }
  })

  it('con el servidor fallando, el intervalo espera a su reintento (no insiste cada minuto)', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await activate(movil)
    let calls = 0
    movil.beforeSend = async (path) => void (path === '/api/sync' && calls++)
    const win = desktopWindow()
    win.focused = true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      current = movil
      await movil.engine.initSync()
      await vi.waitFor(() => expect(movil.state.getSyncStatus().phase).toBe('idle'))
      // Cuatro fallos seguidos (15, 30, 60 s…): el siguiente reintento, a los 2 minutos.
      movil.fail = (path) => path === '/api/sync'
      for (let i = 0; i < 4; i++) await movil.engine.syncNow({ force: true })
      expect(movil.state.getSyncStatus()).toMatchObject({ phase: 'error', error: 'server' })
      const before = calls
      await vi.advanceTimersByTimeAsync(105_000)
      expect(calls).toBe(before)
      // Pasado el reintento, el intervalo vuelve a probar (y el servidor ya responde).
      movil.fail = undefined
      await vi.advanceTimersByTimeAsync(30_000)
      await vi.waitFor(() => expect(movil.state.getSyncStatus().phase).toBe('idle'))
      expect(calls).toBe(before + 1)
    } finally {
      vi.useRealTimers()
      current = null
    }
  })

  it('tras un límite del servidor no reintenta solo (ni el intervalo, ni al volver, ni con un cambio); a mano, sí', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await activate(movil)
    // El servidor responde con un límite (lo que devuelve el Worker cuando D1 se queda sin cuota o sin espacio).
    let answer: { status: number; error: string } | null = null
    let calls = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== '/api/sync') return fakeFetch(input, init)
      calls++
      return answer ? new Response(JSON.stringify({ error: answer.error }), { status: answer.status }) : fakeFetch(input, init)
    })
    const win = desktopWindow()
    win.focused = true
    // Solo el intervalo y el reloj: IndexedDB (simulado) necesita los temporizadores de verdad.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const realWait = (ms: number) => new Promise((r) => globalThis.setTimeout(r, ms))
    const status = () => movil.state.getSyncStatus()
    try {
      current = movil
      await movil.engine.initSync()
      await vi.waitFor(() => expect(calls).toBe(1))
      await vi.waitFor(() => expect(status().phase).toBe('idle'))

      for (const limit of [{ status: 503, error: 'dailyLimit' }, { status: 507, error: 'serverFull' }]) {
        answer = limit
        await movil.engine.syncNow({ force: true })
        expect(status(), limit.error).toMatchObject({ phase: 'error', error: limit.error })
        const before = calls
        // Diez minutos con la ventana en uso, volver a ella y un cambio local: ninguna petición.
        for (let i = 0; i < 40; i++) {
          await vi.advanceTimersByTimeAsync(15_000)
          await realWait(5)
        }
        win.onWindow.focus!(new Event('focus'))
        win.onDocument.visibilitychange!()
        await movil.repo.updateBook(b.id, { rating: limit.status })
        await realWait(2_300) // la subida tras un cambio sale a los 2 s
        expect(calls, limit.error).toBe(before)
        expect(status(), limit.error).toMatchObject({ phase: 'error', error: limit.error })
        // «Sincronizar ahora» sí lo intenta (y, si el servidor ya responde, se recupera).
        answer = null
        await movil.engine.syncNow({ force: true })
        expect(calls, limit.error).toBe(before + 1)
        expect(status().phase, limit.error).toBe('idle')
      }
    } finally {
      vi.useRealTimers()
      current = null
    }
  }, 20_000)

  it('sin vincular no hace ninguna petición', async () => {
    const movil = await device('movil')
    const spy = vi.fn(fakeFetch)
    vi.stubGlobal('fetch', spy)
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await movil.engine.syncNow()
    expect(spy).not.toHaveBeenCalled()
    expect(movil.state.getSyncStatus().phase).toBe('off')
  })
})
