/**
 * Lo que hacen los botones de «Sincronizar» (src/sync/actions.ts), con el motor
 * y el Worker de verdad en memoria (./testing.ts).
 */
import { describe, expect, it, vi } from 'vitest'
import { codeFromQr, errorText, parseLinkInput, SyncApiError } from './actions'
import type { ApiErrorCode } from './protocol'
import { activate, device, fakeFetch, linkWithKey, live, on, setupDevices, sync, titles, TODAY } from './testing'

setupDevices()

const book = (title: string) => ({ title, authors: ['Autora'], source: 'manual' as const })

describe('lo escrito para vincular', () => {
  it('un código de 8 o una clave de 26, con guiones, espacios y minúsculas; lo demás no vale', () => {
    expect(parseLinkInput('7k2m-q9xf')).toEqual({ kind: 'code', value: '7K2MQ9XF' })
    expect(parseLinkInput(' 0123 4567 89ab cdef ghjk mnpq rs ')).toEqual({ kind: 'key', value: '0123456789ABCDEFGHJKMNPQRS' })
    expect(parseLinkInput('hola')).toBeNull()
    expect(parseLinkInput('')).toBeNull()
  })

  it('el código de un QR, sea el enlace /vincular#código o el código solo', () => {
    expect(codeFromQr('https://incipit.jgalilea.workers.dev/vincular#7K2MQ9XF')).toBe('7K2MQ9XF')
    expect(codeFromQr('7k2m-q9xf')).toBe('7K2MQ9XF')
    expect(codeFromQr('https://otra.web/#nada')).toBeNull()
    expect(codeFromQr('https://incipit.jgalilea.workers.dev/vincular#%ZZ')).toBeNull()
  })
})

describe('textos de error', () => {
  it('cada error que puede llegar tiene su texto; los que no esperamos, el genérico', () => {
    const generic = errorText(new Error('lo que sea'))
    const specific: (ApiErrorCode | 'network' | 'blocked')[] = [
      'network',
      'blocked',
      'invalidKey',
      'invalidCode',
      'tooMany',
      'turnstile',
      'passkey',
      'unauthorized',
      'quota',
      'dailyLimit',
      'serverFull',
      'busy',
    ]
    const texts = specific.map((c) => errorText(new SyncApiError(c)))
    for (const [i, text] of texts.entries()) expect(text, specific[i]).not.toBe(generic)
    expect(new Set(texts).size).toBe(texts.length)
    for (const c of ['server', 'badRequest', 'badOrigin', 'notFound'] as const) expect(errorText(new SyncApiError(c))).toBe(generic)
    expect(errorText(new DOMException('cancelado', 'NotAllowedError'))).toMatch(/canceló/)
    // El límite diario dice a qué hora (local) se puede volver a probar.
    expect(errorText(new SyncApiError('dailyLimit'))).toMatch(/a partir de las \d\d:\d\d/)
  })
})

describe('vincular y desvincular', () => {
  it('con la clave: guarda la clave (en grupos) y su huella, y junta las dos bibliotecas', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Del móvil'), 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await tableta.repo.addBook(book('De la tableta'), 'toRead', TODAY)
    const onLinked = vi.fn()
    await on(tableta, () => tableta.actions.link({ kind: 'key', value: key.replace(/-/g, '') }, onLinked))
    expect(onLinked).toHaveBeenCalledOnce()
    const state = await tableta.state.loadSyncState()
    expect(state).toMatchObject({ linked: true, key })
    expect(state.keyId).toBe((await on(movil, () => movil.actions.loadAccount())).keyId)
    expect(await titles(tableta)).toEqual(['De la tableta', 'Del móvil'])
    await sync(movil)
    expect(await titles(movil)).toEqual(['De la tableta', 'Del móvil'])
  })

  it('con un código: no guarda ninguna clave (no la ha visto)', async () => {
    const movil = await device('movil')
    await activate(movil)
    const { code } = await on(movil, () => movil.actions.createLinkCode())
    const tableta = await device('tableta')
    await on(tableta, () => tableta.actions.link({ kind: 'code', value: code }))
    const state = await tableta.state.loadSyncState()
    expect(state.linked).toBe(true)
    expect(state.key).toBeUndefined()
    // El código ya no sirve para otro.
    const otro = await device('otro')
    await expect(on(otro, () => otro.actions.link({ kind: 'code', value: code }))).rejects.toMatchObject({ code: 'invalidCode' })
    expect((await otro.state.loadSyncState()).linked).toBe(false)
  })

  it('desvincular: el servidor olvida este dispositivo y aquí se quedan (o se borran) los libros', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Dune'), 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    expect((await on(movil, () => movil.actions.loadAccount())).devices).toHaveLength(2)

    await on(tableta, () => tableta.actions.unlink(false))
    expect(await tableta.state.loadSyncState()).toMatchObject({ linked: false, cursor: 0 })
    expect((await tableta.state.loadSyncState()).key).toBeUndefined()
    expect(tableta.state.getSyncStatus().phase).toBe('off')
    expect(await titles(tableta)).toEqual(['Dune'])
    expect((await on(movil, () => movil.actions.loadAccount())).devices).toHaveLength(1)

    const otra = await device('otra')
    await linkWithKey(otra, key)
    await on(otra, () => otra.actions.unlink(true))
    expect(await otra.db.books.count()).toBe(0)
    expect(await otra.db.readings.count()).toBe(0)
    // Los del servidor siguen ahí.
    await sync(movil)
    expect(await titles(movil)).toEqual(['Dune'])
  })

  it('desvincular sin conexión no cambia nada aquí (si no, la cookie lo volvería a vincular); si la sesión ya no existía, sí desvincula', async () => {
    const movil = await device('movil')
    await activate(movil)
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('Failed to fetch')
    })
    await expect(on(movil, () => movil.actions.unlink(false))).rejects.toMatchObject({ code: 'network' })
    expect((await movil.state.loadSyncState()).linked).toBe(true)

    vi.stubGlobal('fetch', async () => Response.json({ error: 'unauthorized' }, { status: 401 }))
    await on(movil, () => movil.actions.unlink(false))
    expect((await movil.state.loadSyncState()).linked).toBe(false)
  })

  it('borrar los datos del servidor: los otros dispositivos lo notan y aquí se quedan los libros', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Dune'), 'toRead', TODAY)
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    await on(movil, () => movil.actions.deleteServerData())
    expect((await movil.state.loadSyncState()).linked).toBe(false)
    expect(await titles(movil)).toEqual(['Dune'])
    // La tableta se entera en su próxima sincronización y olvida la clave (ya no vale).
    await sync(tableta)
    expect(tableta.state.getSyncStatus().phase).toBe('lost')
    expect(await tableta.state.loadSyncState()).toMatchObject({ linked: false, lost: true })
    expect((await tableta.state.loadSyncState()).key).toBeUndefined()
    expect(await titles(tableta)).toEqual(['Dune'])
    // La clave ya no entra.
    const otro = await device('otro')
    await expect(on(otro, () => otro.actions.link({ kind: 'key', value: key }))).rejects.toMatchObject({ code: 'invalidKey' })
  })

  it('quitar otro dispositivo de la lista: deja de sincronizar en su próxima vuelta', async () => {
    const movil = await device('movil')
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    const info = await on(movil, () => movil.actions.loadAccount())
    const other = info.devices.find((d) => !d.current)!
    await on(movil, () => movil.actions.removeDevice(other.id))
    await sync(tableta)
    expect(tableta.state.getSyncStatus().phase).toBe('lost')
    // El móvil sigue como estaba.
    await sync(movil)
    expect(movil.state.getSyncStatus().phase).toBe('idle')
  })
})

describe('desvinculado desde fuera sin haber sincronizado aún', () => {
  it.each([
    ['borrar los datos del servidor', (d: Awaited<ReturnType<typeof device>>): Promise<unknown> => d.actions.deleteServerData()],
    ['pedir un código', (d: Awaited<ReturnType<typeof device>>): Promise<unknown> => d.actions.createLinkCode()],
    ['cargar la pantalla', (d: Awaited<ReturnType<typeof device>>): Promise<unknown> => d.actions.loadAccount()],
    ['crear una clave nueva', (d: Awaited<ReturnType<typeof device>>): Promise<unknown> => d.actions.rotateKey()],
  ])('al %s, queda como desvinculado en el momento y sin la clave', async (_, run) => {
    const movil = await device('movil')
    const key = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, key)
    const info = await on(movil, () => movil.actions.loadAccount())
    await on(movil, () => movil.actions.removeDevice(info.devices.find((d) => !d.current)!.id))

    await expect(on(tableta, () => run(tableta))).rejects.toMatchObject({ code: 'unauthorized' })
    expect(tableta.state.getSyncStatus().phase).toBe('lost')
    const state = await tableta.state.loadSyncState()
    expect(state).toMatchObject({ linked: false, lost: true })
    expect(state.key).toBeUndefined()
    // Los datos del servidor siguen: quien lo quitó sigue como estaba.
    expect((await on(movil, () => movil.actions.loadAccount())).devices).toHaveLength(1)
  })
})

describe('clave nueva', () => {
  it('la anterior deja de valer; este dispositivo guarda la nueva y el otro olvida la que tenía', async () => {
    const movil = await device('movil')
    const oldKey = await activate(movil)
    const tableta = await device('tableta')
    await linkWithKey(tableta, oldKey)
    const newKey = await on(movil, () => movil.actions.rotateKey())
    expect(newKey).not.toBe(oldKey)
    const state = await movil.state.loadSyncState()
    expect(state.key).toBe(newKey)
    const info = await on(movil, () => movil.actions.loadAccount())
    expect(state.keyId).toBe(info.keyId)
    // La tableta sigue vinculada (su sesión vale), pero la clave que guardaba ya no: la olvida al abrir «Sincronizar».
    expect((await tableta.state.loadSyncState()).key).toBe(oldKey)
    await on(tableta, () => tableta.actions.loadAccount())
    expect((await tableta.state.loadSyncState()).key).toBeUndefined()
    expect((await tableta.state.loadSyncState()).linked).toBe(true)
    // Con la vieja no entra nadie; con la nueva, sí.
    const otro = await device('otro')
    await expect(on(otro, () => otro.actions.link({ kind: 'key', value: oldKey }))).rejects.toMatchObject({ code: 'invalidKey' })
    await on(otro, () => otro.actions.link({ kind: 'key', value: newKey }))
    expect((await otro.state.loadSyncState()).linked).toBe(true)
  })
})

describe('activar', () => {
  it('crea la cuenta con el token, avisa al crearla, sube la biblioteca y devuelve la clave', async () => {
    const movil = await device('movil')
    await movil.repo.addBook(book('Dune'), 'reading', TODAY)
    const onCreated = vi.fn()
    const key = await on(movil, () => movil.actions.activate('token', onCreated))
    expect(key).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{1,4}){6}$/)
    expect(onCreated).toHaveBeenCalledOnce()
    expect(await movil.state.loadSyncState()).toMatchObject({ linked: true, key })
    expect(await movil.db.books.where('dirty').equals(1).count()).toBe(0)
    const info = await on(movil, () => movil.actions.loadAccount())
    expect(info.records).toBe(2)
  })

  it('si Turnstile no da el visto bueno, no se activa nada', async () => {
    const movil = await device('movil')
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === '/api/account' ? Response.json({ error: 'turnstile' }, { status: 403 }) : fakeFetch(input, init),
    )
    await expect(on(movil, () => movil.actions.activate('token'))).rejects.toMatchObject({ code: 'turnstile' })
    expect((await movil.state.loadSyncState()).linked).toBe(false)
    expect(await live(movil)).toEqual([])
  })
})
