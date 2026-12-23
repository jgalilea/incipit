// Comprobaciones del boceto G (g-sincronizar.html): el recorrido entero con
// los dos teléfonos, en claro y en oscuro, con capturas en [carpeta].
//   node herramientas/bocetos/prueba-sincronizar.cjs [carpeta]
const path = require('path')
const { lanza, boceto, salida } = require('./navegador.cjs')

const dir = salida(process.argv[2])
let fallos = 0
const ok = (cond, texto) => {
  console.log(`${cond ? '✓' : '✗'} ${texto}`)
  if (!cond) fallos++
}

;(async () => {
  const browser = await lanza()
  const page = await browser.newPage({ viewport: { width: 1000, height: 1000 }, deviceScaleFactor: 1 })
  const errores = []
  page.on('pageerror', (e) => errores.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errores.push(m.text()))
  await page.goto(boceto('g-sincronizar.html'), { waitUntil: 'load', timeout: 120000 })

  const A = page.locator('[data-tel="A"]')
  const B = page.locator('[data-tel="B"]')
  const toca = async (tel, texto) => {
    await tel.getByRole('button', { name: texto, exact: true }).first().click()
    await page.waitForTimeout(120)
  }
  const foto = async (tel, nombre) => tel.screenshot({ path: path.join(dir, `g-${nombre}.png`) })
  const texto = (tel) => tel.innerText()

  // 1. Ajustes del móvil: la fila nueva
  await toca(A, 'Ajustes')
  ok((await texto(A)).includes('Sincronizar dispositivos'), 'Ajustes tiene «Sincronizar dispositivos»')
  ok((await texto(A)).includes('Desactivada'), 'sin cuenta, la fila dice «Desactivada»')
  await foto(A, '01-ajustes')

  // 2. Crear cuenta
  await A.getByRole('button', { name: /Sincronizar dispositivos/ }).click()
  await foto(A, '02-sin-cuenta')
  await toca(A, 'Activar la sincronización')
  await page.waitForTimeout(900)
  await foto(A, '03-creando')
  await A.getByText('Tu clave').waitFor({ timeout: 6000 })
  const clave = (await A.locator('.key-box').innerText()).trim()
  ok(/^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{2}$/.test(clave), `la clave tiene 26 caracteres en grupos de 4 (${clave})`)
  await foto(A, '04-clave')
  await toca(A, 'Ya la he guardado')
  await foto(A, '05-oferta-passkey')
  await toca(A, 'Añadir passkey')
  await foto(A, '06-hoja-passkey')
  await toca(A, 'Continuar')
  ok((await texto(A)).includes('Passkey añadida'), 'la passkey se añade')
  ok((await texto(A)).includes('Sincronizado'), 'estado «Sincronizado»')
  await foto(A, '07-vinculado')

  // 3. QR en el móvil y lector en la tableta
  await toca(A, 'Mostrar QR')
  const codigo = (await A.locator('.qr-code').innerText()).trim()
  ok(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/.test(codigo), `el QR lleva un código de 8 caracteres (${codigo})`)
  ok((await texto(A)).includes('Caduca en'), 'el código caduca')
  await foto(A, '08-qr')
  await toca(B, 'Ajustes')
  await B.getByRole('button', { name: /Sincronizar dispositivos/ }).click()
  await toca(B, 'Vincular este dispositivo')
  await foto(B, '09-vincular')
  await toca(B, 'Escanear QR')
  await page.waitForTimeout(500)
  await foto(B, '10-camara')
  await B.getByText('Vinculado:').waitFor({ timeout: 6000 })
  ok((await texto(B)).includes('221 libros de la cuenta y 12 de aquí'), 'al vincular se juntan las bibliotecas')
  await foto(B, '11-tableta-vinculada')
  ok((await texto(A)).includes('Tu tableta vinculado'), 'el móvil ve que el código se usó')
  ok((await texto(B)).includes('Este dispositivo no conoce la clave'), 'la tableta (entró con QR) no conoce la clave')

  // 4. Un cambio viaja: progreso en el móvil, la tableta lo recibe al volver a ella
  await toca(A, '← Ajustes')
  await toca(A, '← Biblioteca')
  await toca(A, '+5')
  await page.waitForTimeout(900)
  ok((await A.locator('.now-pct').innerText()).startsWith('50'), 'el móvil pasa a 50 %')
  await toca(B, '← Ajustes')
  await toca(B, '← Biblioteca')
  await page.waitForTimeout(900)
  ok((await B.locator('.now-pct').innerText()).startsWith('50'), 'la tableta recibe el 50 %')
  ok((await texto(B)).includes('229'), 'la tableta tiene la biblioteca junta (229)')
  await foto(B, '12-tableta-recibe')

  ok((await A.locator('.sync-mark').innerText()).trim() === 'SINCRONIZADO', 'la Biblioteca enseña «Sincronizado» bajo la fecha')
  await foto(A, '12b-biblioteca-marca')

  // 5. Sin conexión: los cambios esperan
  await page.locator('[data-sin-conexion="B"]').click()
  await toca(B, '+5')
  await toca(B, 'Ajustes')
  ok((await texto(B)).includes('Sin conexión · 1'), 'sin conexión, se cuentan los cambios por subir')
  await foto(B, '13-sin-conexion')
  await toca(B, '← Biblioteca')
  ok((await B.locator('.sync-mark').innerText()).trim() === 'SIN CONEXIÓN', 'la marca dice «Sin conexión»')
  await toca(B, 'Ajustes')
  await page.locator('[data-sin-conexion="B"]').click()
  await page.waitForTimeout(900)
  await toca(A, 'Ajustes')
  await toca(A, '← Biblioteca')
  await page.waitForTimeout(900)
  ok((await A.locator('.now-pct').innerText()).startsWith('55'), 'al volver la conexión, el cambio llega al móvil')

  // 6. Código o clave escritos (errores)
  await toca(A, 'Ajustes')
  await A.getByRole('button', { name: /Sincronizar dispositivos/ }).click()
  await toca(A, 'Ver')
  ok((await A.locator('.key-box').innerText()).trim() === clave, 'el móvil puede ver la clave')
  // Desvincular la tableta desde el móvil
  await A.getByRole('button', { name: 'Desvincular', exact: true }).first().click()
  await foto(A, '14-desvincular-otro')
  await A.locator('.confirm').getByRole('button', { name: 'Desvincular', exact: true }).click()
  await B.getByRole('button', { name: /Sincronizar dispositivos/ }).click()
  await page.waitForTimeout(300)
  ok((await texto(B)).includes('Desvinculado desde otro dispositivo') || (await texto(B)).includes('se desvinculó desde otro'), 'la tableta se entera de que la desvincularon')
  await foto(B, '15-tableta-desvinculada')
  // Volver a vincular con la clave escrita (minúsculas y espacios)
  await toca(B, 'Vincular este dispositivo')
  await B.locator('input').fill('1234')
  await toca(B, 'Vincular')
  ok((await texto(B)).includes('El código tiene 8 caracteres'), 'avisa si lo escrito no tiene la longitud')
  await B.locator('input').fill(clave.toLowerCase().replace(/-/g, ' '))
  await toca(B, 'Vincular')
  await B.getByText('Vinculado:').waitFor({ timeout: 6000 })
  ok(true, 'vincula con la clave escrita en minúsculas y con espacios')
  ok(!(await texto(B)).includes('no conoce la clave'), 'entrando con la clave, la tableta sí la conoce')

  // 7. Borrar la cuenta desde el móvil
  await toca(A, 'Borrar mis datos del servidor')
  await foto(A, '16-borrar')
  await A.locator('.confirm').getByRole('button', { name: 'Borrar mis datos del servidor' }).click()
  ok((await texto(A)).includes('Datos del servidor borrados'), 'los datos del servidor se borran')
  await toca(B, '← Ajustes')
  await page.waitForTimeout(300)
  ok((await texto(B)).includes('Borrada'), 'la tableta se entera de que se borró la sincronización')

  // 8. Privacidad y tema oscuro
  await toca(A, '← Ajustes')
  await toca(A, 'Privacidad')
  await foto(A, '17-privacidad')
  await page.locator('[data-tema="oscuro"]').click()
  await toca(A, '← Volver')
  await A.getByRole('button', { name: /Sincronizar dispositivos/ }).click()
  await foto(A, '18-oscuro-sin-cuenta')
  await toca(A, 'Activar la sincronización')
  await A.getByText('Tu clave').waitFor({ timeout: 6000 })
  await toca(A, 'Ya la he guardado')
  await toca(A, 'Ahora no')
  await toca(A, 'Mostrar QR')
  await foto(A, '19-oscuro-vinculado')
  const fondoQr = await A.locator('.qr').evaluate((e) => getComputedStyle(e).backgroundColor)
  ok(fondoQr === 'rgb(255, 255, 255)', 'el QR sigue siendo negro sobre blanco en oscuro')

  const todo = await page.locator('.pantalla').allInnerTexts()
  ok(!/crear cuenta|tu cuenta|ya tengo cuenta/i.test(todo.join(' ')), 'la interfaz no habla de «crear cuenta»')
  ok(errores.length === 0, `sin errores de JavaScript${errores.length ? ': ' + errores.join(' | ') : ''}`)
  console.log(`\nCapturas en ${dir}`)
  await browser.close()
  process.exit(fallos ? 1 : 0)
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
