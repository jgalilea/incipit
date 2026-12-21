const { lanza, boceto, salida } = require('./navegador.cjs');
const path = require('path');
const URL = boceto('e-propuesta.html');
// muestras.cjs [carpeta-capturas] [carpeta-muestras]
const S = salida(process.argv[2]);
const M = process.argv[3] || path.resolve(__dirname, '../../bocetos/muestras');
(async () => {
  const browser = await lanza();
  const tomas = [
    // [escala, formato, libros, carpeta, nombre]
    [6, '916', 12, M, 'resumen-9x16-12-libros-2160x3840.png'],
    [6, '916', 120, M, 'resumen-9x16-120-libros-2160x3840.png'],
    [3, '916', 120, M, 'resumen-9x16-120-libros-1080x1920.png'],
    [6, '45', 12, M, 'resumen-4x5-12-libros-2160x2700.png'],
    [6, '11', 12, M, 'resumen-1x1-12-libros-2160x2160.png'],
    [1, '916', 12, S, 'r-916-12.png'], [1, '45', 12, S, 'r-45-12.png'], [1, '11', 12, S, 'r-11-12.png'],
    [1, '916', 120, S, 'r-916-120.png'], [1, '45', 120, S, 'r-45-120.png'], [1, '11', 120, S, 'r-11-120.png'],
  ];
  for (const escala of [6, 3, 1]) {
    const ctx = await browser.newContext({ viewport: { width: 1500, height: 1300 }, deviceScaleFactor: escala });
    const page = await ctx.newPage();
    await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
    await page.addStyleTag({ content: '.historia{border-radius:0!important;box-shadow:none!important}' });
    for (const [e, fmt, n, dir, nombre] of tomas.filter(t => t[0] === escala)) {
      await page.click(`#e-formatos [data-formato="${fmt}"]`); await page.click(`#e-n [data-n="${n}"]`);
      await page.waitForFunction(() => [...document.querySelectorAll('#e-historia img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 120000 });
      await page.waitForTimeout(300);
      const b = await page.locator('#e-historia').boundingBox(); await page.screenshot({ path: `${dir}/${nombre}`, clip: { x: Math.round(b.x), y: Math.round(b.y), width: 360, height: { '916': 640, '45': 450, '11': 360 }[fmt] } });
      console.log('hecha', nombre);
    }
    await ctx.close();
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
