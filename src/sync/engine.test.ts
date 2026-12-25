/**
 * El motor de sincronización de punta a punta: varios «dispositivos» (cada uno
 * con su IndexedDB y sus cookies) contra el Worker de verdad, en memoria, con
 * el D1 simulado de worker/test (banco de pruebas en ./testing.ts).
 */
import { describe, expect, it, vi } from 'vitest'
import { activate, browserWindow, device, dirtyCount, fakeFetch, getCurrent, linkWithKey, live, on, setCurrent, setupDevices, sync, titles, TODAY } from './testing'

setupDevices()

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
    await movil.db.settings.put({ id: 'settings', updatedAt: Date.now(), deleted: 0, accent: 'green', theme: 'dark', defaultUnit: 'pages', country: 'AR' })
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect(await tableta.db.settings.get('settings')).toMatchObject({ accent: 'green', theme: 'dark', defaultUnit: 'pages', country: 'AR' })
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
    setCurrent(movil)
    const inFlight = movil.engine.syncNow()
    await new Promise((r) => setTimeout(r, 20))
    expect(movil.state.getSyncStatus().phase).toBe('syncing')
    // El usuario desvincula mientras la petición viaja.
    await movil.engine.stopLinked(false)
    release()
    await inFlight
    setCurrent(null)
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
    setCurrent(movil)
    void movil.engine.syncNow()
    await new Promise((r) => setTimeout(r, 20))
    await movil.engine.stopLinked(false)
    await movil.api.loginWithKey(key, 'movil')
    await movil.engine.startLinked({ key })
    setCurrent(null)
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
      setCurrent(movil)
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
      setCurrent(null)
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
      setCurrent(portatil)
    }

    const win = browserWindow()
    const { onDocument, onWindow } = win
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const idle = () => vi.waitFor(() => expect(portatil.state.getSyncStatus().phase).toBe('idle'))
    try {
      setCurrent(portatil)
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
      setCurrent(null)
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
      if (offline && getCurrent() === portatil) throw new TypeError('Failed to fetch')
      return fakeFetch(input, init)
    })
    const win = browserWindow()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const status = () => portatil.state.getSyncStatus()
    try {
      setCurrent(portatil)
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
      setCurrent(portatil)
      await vi.advanceTimersByTimeAsync(60_000)
      offline = false

      // Al rato vuelve al portátil (sin que haya llegado el aviso de «conexión recuperada»): mira enseguida.
      win.visibilityState = 'visible'
      win.onDocument.visibilitychange!()
      await vi.waitFor(async () => expect((await portatil.db.books.get(b.id))!.rating).toBe(9))
      await vi.waitFor(() => expect(status().phase).toBe('idle'))
    } finally {
      vi.useRealTimers()
      setCurrent(null)
    }
  })

  it('con el servidor fallando, el intervalo espera a su reintento (no insiste cada minuto)', async () => {
    const movil = await device('movil')
    await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'reading', TODAY)
    await activate(movil)
    let calls = 0
    movil.beforeSend = async (path) => void (path === '/api/sync' && calls++)
    const win = browserWindow()
    win.focused = true
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      setCurrent(movil)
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
      setCurrent(null)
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
    const win = browserWindow()
    win.focused = true
    // Solo el intervalo y el reloj: IndexedDB (simulado) necesita los temporizadores de verdad.
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    const realWait = (ms: number) => new Promise((r) => globalThis.setTimeout(r, ms))
    const status = () => movil.state.getSyncStatus()
    try {
      setCurrent(movil)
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
      setCurrent(null)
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

describe('géneros y la versión anterior (fase 4)', () => {
  it('la primera sincronización con géneros vuelve a bajarlo todo y recupera los que la versión vieja descartó', async () => {
    const movil = await device('movil')
    const b = await movil.repo.addBook({ title: 'Dune', authors: ['Frank Herbert'], source: 'manual' }, 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await movil.repo.updateBook(b.id, { genres: { ids: ['scifi'], source: 'manual' } })
    await sync(movil)
    await sync(tableta)

    // La tableta, como la dejaba la versión anterior: con el reloj del campo pero sin el campo, con el
    // cursor ya adelantado y sin la marca de esta versión.
    const stored = (await tableta.db.books.get(b.id))!
    const { genres: _g, ...old } = stored
    await tableta.db.books.put({ ...old, __fromSync: true } as never)
    await tableta.db.meta.delete('genresCursorReset')
    expect((await tableta.db.books.get(b.id))!.genres).toBeUndefined()
    const cursor = (await tableta.state.loadSyncState()).cursor
    expect(cursor).toBeGreaterThan(0)

    let asked: number | undefined
    tableta.beforeSend = async (path, body) => {
      if (path === '/api/sync') asked ??= (body as { cursor: number }).cursor
    }
    await sync(tableta)
    expect(asked).toBe(0)
    expect((await tableta.db.books.get(b.id))!.genres).toEqual({ ids: ['scifi'], source: 'manual' })
    expect(await dirtyCount(tableta)).toBe(0)

    // Solo una vez.
    asked = undefined
    await sync(tableta)
    expect(asked).toBeGreaterThan(0)
  })

  it('lo manual gana a lo automático al fundir gemelos', async () => {
    const movil = await device('movil')
    const a = await movil.repo.addBook(
      { title: 'Dune', authors: ['F. H.'], source: 'manual', workId: 'OL2W', addedAt: '2020-01-01', genres: { ids: ['scifi'], source: 'auto' } },
      'toRead',
      TODAY,
    )
    const b = await movil.repo.addBook(
      { title: 'Dune', authors: ['F. H.'], source: 'manual', workId: 'OL2W', genres: { ids: ['fantasy'], source: 'manual' } },
      'toRead',
      TODAY,
    )
    expect(await movil.duplicates.mergeDuplicates((await movil.db.books.get(b.id))!)).toBe(a.id)
    expect((await movil.db.books.get(a.id))!.genres).toEqual({ ids: ['fantasy'], source: 'manual' })
  })
})

describe('el país y la versión anterior (fase 4)', () => {
  it('lo que sube un dispositivo viejo (con «editionCountry» y sin país) no pisa el país elegido', async () => {
    const movil = await device('movil')
    await movil.db.settings.put({ id: 'settings', updatedAt: Date.now(), deleted: 0, accent: 'blue', theme: 'auto', defaultUnit: 'percent', country: 'AR' })
    const key = await activate(movil)
    const vieja = await device('vieja')
    await linkWithKey(vieja, key)
    // La versión anterior: sus ajustes no tienen país y guardan siempre «ES» en otro campo; cambia el tema.
    const { country: _c, ...old } = (await vieja.db.settings.get('settings'))!
    await vieja.db.settings.put({ ...old, editionCountry: 'ES', __fromSync: true } as never)
    await vieja.db.settings.put({ ...(await vieja.db.settings.get('settings'))!, theme: 'dark', updatedAt: Date.now() })
    await sync(vieja)
    await sync(movil)
    expect(await movil.db.settings.get('settings')).toMatchObject({ theme: 'dark', country: 'AR' })
    expect(await dirtyCount(movil)).toBe(0)
  })
})
