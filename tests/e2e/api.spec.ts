/**
 * Prueba de humo de la API contra el Worker de verdad (workerd con D1 local,
 * servido por `vite preview` con el plugin de Cloudflare): crear cuenta,
 * sincronizar, leerlo desde otra sesión entrando con la clave y borrar la cuenta.
 *
 * Cada «dispositivo» es un contexto de peticiones con sus propias cookies. En
 * local el Worker respeta la cabecera CF-Connecting-IP (en Cloudflare la pone
 * la red), así que cada prueba usa una IP propia y no choca con el límite de 10
 * entradas por minuto y por IP.
 */
import { expect, test, type APIRequestContext } from '@playwright/test'

test('API: cuenta, sincronización entre dos sesiones y borrado', async ({ playwright, baseURL }) => {
  const ip = `198.51.100.${Math.floor(Math.random() * 250) + 1}`
  const device = (): Promise<APIRequestContext> =>
    playwright.request.newContext({ baseURL, extraHTTPHeaders: { Origin: baseURL!, 'CF-Connecting-IP': ip } })
  const phone = await device()
  const laptop = await device()

  // Crear la cuenta (en localhost, `local-bypass` de .dev.vars se salta Turnstile).
  const created = await phone.post('/api/account', { data: { device: 'iPhone · Safari' } })
  expect(created.status()).toBe(200)
  expect(created.headers()['cache-control']).toBe('no-store')
  const { key } = (await created.json()) as { key: string }
  expect(key).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}-[0-9A-HJKMNP-TV-Z]{2}$/)
  const cookies = await phone.storageState()
  expect(cookies.cookies.find((c) => c.name === 'incipit')).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' })
  expect(cookies.cookies.find((c) => c.name === 'incipit_linked')).toMatchObject({ value: '1', httpOnly: false })

  // Subir un libro.
  const book = { id: 'b1', title: 'Nada', authors: ['Carmen Laforet'], status: 'read', updatedAt: 1000, clocks: { title: 1000, authors: 1000, status: 1000 } }
  const pushed = await phone.post('/api/sync', { data: { cursor: 0, changes: [{ kind: 'book', id: 'b1', data: book }] } })
  expect(pushed.status()).toBe(200)
  expect(await pushed.json()).toEqual({ cursor: 1, changes: [], more: false })

  // Otra sesión entra con la clave (escrita en minúsculas y con espacios) y lo baja.
  const login = await laptop.post('/api/login/key', { data: { key: key.toLowerCase().replace(/-/g, ' '), device: 'Mac · Firefox' } })
  expect(login.status()).toBe(200)
  const pulled = await laptop.post('/api/sync', { data: { cursor: 0, changes: [] } })
  expect(await pulled.json()).toEqual({ cursor: 1, changes: [{ kind: 'book', id: 'b1', data: book }], more: false })
  const info = (await (await laptop.get('/api/account')).json()) as { devices: { device: string; current: boolean }[]; records: number }
  expect(info.records).toBe(1)
  expect(info.devices.map((d) => [d.device, d.current])).toEqual([
    ['iPhone · Safari', false],
    ['Mac · Firefox', true],
  ])

  // Borrar la cuenta: la otra sesión deja de valer y la clave también.
  const deleted = await phone.delete('/api/account', { headers: { 'Content-Type': 'application/json' } })
  expect(deleted.status()).toBe(200)
  expect((await laptop.get('/api/account')).status()).toBe(401)
  expect((await laptop.post('/api/login/key', { data: { key } })).status()).toBe(401)

  // Y lo que no es de la API sigue siendo la app (rutas de la SPA).
  const page = await phone.get('/libro/b1')
  expect(page.headers()['content-type']).toContain('text/html')
  await phone.dispose()
  await laptop.dispose()
})
