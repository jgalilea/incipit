const { lanza, boceto } = require('./navegador.cjs');
const B = boceto('') + '/';
(async () => {
  const browser = await lanza();
  const page = await browser.newPage({ viewport: { width: 1480, height: 1000 } });
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => m.type() === 'error' && errores.push(m.text()));
  for (const f of ['index', 'a-editorial', 'b-suizo', 'c-suave', 'd-oscuro', 'puntuacion']) {
    await page.goto(B + f + '.html', { waitUntil: 'load', timeout: 120000 });
    const rotas = await page.$$eval('img.portada', imgs => imgs.filter(i => i.complete && i.naturalWidth === 0).length);
    const fallback = await page.$$eval('.sin-portada', d => d.length);
    console.log(f.padEnd(12), 'sliders:', await page.$$eval('[role=slider]', s => s.length), '| portadas tipográficas:', fallback, '| imgs rotas:', rotas);
  }
  // Interacción en puntuación
  const s = page.locator('.escenario [role=slider]').first();
  await s.focus(); await page.keyboard.press('ArrowRight');
  const vals = await page.$$eval('.escenario [data-puntuacion]', e => e.map(x => x.dataset.valor).join(','));
  console.log('Tras ArrowRight en la 1.ª (todas deberían ser 8):', vals);
  const box = await page.locator('.escenario [data-puntuacion="estante"] .r-pista').boundingBox();
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height / 2);
  console.log('Clic al 25 % del estante (debería ser 3):', await page.$$eval('.escenario [data-puntuacion]', e => e.map(x => x.dataset.valor).join(',')));
  console.log('aria-valuetext:', await s.getAttribute('aria-valuetext'));
  // Suizo: el número grande sigue a la puntuación
  await page.goto(B + 'b-suizo.html', { waitUntil: 'load', timeout: 120000 });
  const sz = page.locator('[role=slider]').first(); await sz.focus(); await page.keyboard.press('End');
  console.log('Suizo, tras End (debería ser 10):', await page.textContent('#sz-nota'));
  console.log('Errores JS/consola:', errores.length ? errores : 'ninguno');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
