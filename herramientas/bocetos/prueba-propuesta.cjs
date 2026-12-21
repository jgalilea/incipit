const { lanza, boceto, salida } = require('./navegador.cjs');
const URL = boceto('e-propuesta.html');
const S = salida(process.argv[2]);
const ok = (c, m) => console.log((c ? 'OK    ' : 'FALLO ') + m);
(async () => {
  const browser = await lanza();
  const ctx = await browser.newContext({ viewport: { width: 1500, height: 1300 } });
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => m.type() === 'error' && errores.push(m.text()));
  await page.goto(URL, { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'load', timeout: 120000 });
  await page.waitForTimeout(1500);
  const fila = id => page.locator(`#e-leyendo [data-id="${id}"]`);
  const pag = async id => (await fila(id).locator('.sz-pag').textContent()).trim();

  console.log('— Progreso');
  await fila('junco').locator('.sz-pct').click();
  ok(await fila('junco').locator('[data-campo]').inputValue() === '62', 'por defecto en %: el campo muestra 62');
  await fila('junco').locator('[data-accion=mas]').click();
  ok(await pag('junco') === 'Pág. 311 de 464', '+5 % → ' + await pag('junco'));
  await fila('junco').locator('[data-accion=listo]').click();
  await fila('dune').locator('.e-anotar').click();
  await fila('dune').locator('[data-accion=mas]').click();
  ok(await pag('dune') === 'Pág. 30 de 604', 'Dune empieza en %: +5 % → ' + await pag('dune'));
  await page.click('#aj-unidad [data-def=pag]');
  await fila('dune').locator('[data-accion=mas]').click();
  ok(await pag('dune') === 'Pág. 40 de 604', 'Ajustes → páginas por defecto: +10 → ' + await pag('dune'));
  await page.click('#aj-unidad [data-def=pct]');
  await page.keyboard.press('Escape');

  console.log('— Quitar la puntuación');
  const sl = page.locator('.sz-puntua [role=slider]'), quitar = page.locator('.sz-puntua .r-quitar');
  ok(await quitar.isVisible(), 'con nota 9 se ve el botón ×');
  await quitar.click();
  ok(await page.textContent('#e-nota') === '–' && await sl.getAttribute('aria-valuetext') === 'Sin puntuar', 'tras × → nota «–», «Sin puntuar»');
  ok(await quitar.evaluate(b => getComputedStyle(b).visibility) === 'hidden' && await quitar.isDisabled(), 'sin nota, el × se oculta y se desactiva');
  await sl.focus(); await page.keyboard.press('End');
  ok(await page.textContent('#e-nota') === '10' && await quitar.evaluate(b => getComputedStyle(b).visibility) === 'visible', 'volver a puntuar → 10 y vuelve el ×');
  await sl.focus(); await page.keyboard.press('ArrowLeft');

  console.log('— Lecturas');
  const lect = async () => page.$$eval('#f-lecturas .f-lect-fila', b => b.map(x => x.innerText.replace(/\s+/g, ' ').trim()));
  const toast = async () => (await page.textContent('#f-toast-txt')).trim();
  const est = async () => page.getAttribute('#f-estados [aria-pressed=true]', 'data-estado');
  ok(JSON.stringify(await lect()) === JSON.stringify(['01 12 mar 2015 → 9 abr 2015 29 d', '02 2 ene 2026 → 14 ene 2026 13 d']), 'estado inicial: ' + JSON.stringify(await lect()));
  await page.click('#f-estados [data-estado=leyendo]');
  ok((await lect()).length === 3 && (await lect())[2].includes('EN CURSO') && await toast() === 'Relectura empezada hoy', 'Leyendo → relectura 03 en curso · «' + await toast() + '»');
  ok(await page.locator('[data-f=nueva]').count() === 0, 'con una lectura abierta no se ofrece «+ Releer»');
  await page.click('#f-estados [data-estado=leido]');
  ok((await lect())[2] === '03 21 dic 2026 → 21 dic 2026 1 d' && await toast() === 'Terminado hoy, en 1 día', 'Leído → cierra hoy · «' + await toast() + '»');
  await page.click('#f-toast-btn');
  ok((await lect())[2].includes('EN CURSO') && await est() === 'leyendo', 'Deshacer → vuelve a en curso');
  await page.click('#f-estados [data-estado=pendiente]');
  ok((await lect()).length === 2 && await toast() === 'Se descarta la lectura en curso', 'Pendiente → descarta la abierta');
  await page.click('#f-toast-btn');
  await page.click('#f-estados [data-estado=abandonado]');
  ok((await lect())[2].includes('ABANDONADA') && await est() === 'abandonado', 'Abandonado → cierra como abandonada');
  await page.click('#f-estados [data-estado=leyendo]');
  ok((await lect()).length === 3 && (await lect())[2].includes('EN CURSO') && await toast() === 'Retomas la lectura que habías dejado', 'Leyendo tras abandonar → la retoma');
  // Editar fechas de la 01
  await page.click('#f-lecturas [data-i="0"] .f-lect-fila');
  await page.locator('[data-campo-f=inicio]').fill('2015-03-01');
  ok((await lect())[0] === '01 1 mar 2015 → 9 abr 2015 40 d', 'editar inicio → ' + (await lect())[0]);
  // Eliminar la 03 (en curso) → estado deducido
  await page.click('#f-lecturas [data-i="2"] .f-lect-fila');
  await page.click('#f-lecturas [data-f=borrar]');
  ok((await lect()).length === 2 && await est() === 'leido' && await page.locator('[data-f=nueva]').count() === 1, 'eliminar la en curso → estado Leído y vuelve «+ Releer»');

  console.log('— Acento');
  const fondoExp = () => page.$eval('.ex-e', e => getComputedStyle(e).backgroundColor + ' / ' + getComputedStyle(e).color);
  await page.click('[data-acento=amarillo]');
  ok(await fondoExp() === 'rgb(255, 212, 0) / rgb(11, 11, 11)', 'amarillo: exportación amarilla con texto negro → ' + await fondoExp());
  ok(await page.$eval('.e-estante.activo i', e => getComputedStyle(e).backgroundColor) === 'rgb(255, 212, 0)', 'amarillo: icono del estante activo');
  ok(await page.$eval('.sz-mas', e => getComputedStyle(e).color) === 'rgb(11, 11, 11)', 'amarillo: los textos «de acento» pasan a negro (legibles)');
  await page.screenshot({ path: S + '/e4-amarillo.png' });
  await page.click('[data-acento=verde]');
  ok((await fondoExp()).startsWith('rgb(0, 135, 90)'), 'verde → ' + await fondoExp());
  await page.click('[data-acento=azul]');

  console.log('— Tema');
  const fondo = () => page.$eval('#e-bib', e => getComputedStyle(e.closest('.pantalla')).backgroundColor);
  ok(await page.getAttribute('#aj-tema [aria-pressed=true]', 'data-tema') === 'auto', 'por defecto: Automático');
  await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(100);
  ok(await fondo() === 'rgb(14, 14, 14)', 'Auto + sistema oscuro → app oscura (' + await fondo() + ')');
  await page.emulateMedia({ colorScheme: 'light' }); await page.waitForTimeout(100);
  ok(await fondo() === 'rgb(255, 255, 255)', 'Auto + sistema claro → app clara');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('#aj-tema [data-tema=claro]');
  ok(await fondo() === 'rgb(255, 255, 255)', '«Claro» manda aunque el sistema esté oscuro');
  await page.click('#aj-tema [data-tema=oscuro]');
  ok(await fondo() === 'rgb(14, 14, 14)', '«Oscuro» → app oscura');
  const listo = await page.$eval('#f-estados [aria-pressed=true]', e => getComputedStyle(e).backgroundColor + ' / ' + getComputedStyle(e).color);
  ok(listo === 'rgb(242, 242, 242) / rgb(14, 14, 14)', 'botón activo legible en oscuro → ' + listo);
  await page.click('[data-acento=negro]');
  const neg = await page.$eval('[data-acento=negro]', b => b.innerText.trim());
  const estAct = await page.$eval('.e-estante.activo i', e => getComputedStyle(e).backgroundColor);
  ok(neg === 'BLANCO' && estAct === 'rgb(242, 242, 242)', 'acento «negro» en oscuro se ve blanco y se llama Blanco');
  ok(await page.$eval('.ex-e', e => getComputedStyle(e).backgroundColor) === 'rgb(17, 17, 17)', 'la exportación no cambia con el tema (negro sigue negro)');
  await page.screenshot({ path: S + '/e5-oscuro-negro.png' });
  await page.click('[data-acento=azul]');
  ok(await page.$eval('.sz-mas', e => getComputedStyle(e).color) === 'rgb(140, 156, 255)', 'azul en oscuro: el texto de acento se aclara para leerse');
  await page.screenshot({ path: S + '/e5-oscuro-azul.png' });
  await page.click('#aj-tema [data-tema=auto]'); await page.emulateMedia({ colorScheme: 'light' });

  console.log('— Formatos y mosaico');
  for (const fmt of ['916', '45', '11']) for (const n of [12, 45, 120]) {
    await page.click(`#e-formatos [data-formato="${fmt}"]`); await page.click(`#e-n [data-n="${n}"]`);
    const m = await page.evaluate(() => {
      const h = document.getElementById('e-historia'), ex = h.querySelector('.ex-e'), rej = document.getElementById('e-rejilla');
      const R = s => document.querySelector(s).getBoundingClientRect();
      return { alto: Math.round(h.getBoundingClientRect().height), portadas: rej.children.length, desborda: ex.scrollHeight > ex.clientHeight + 1,
        solape: R('#e-rejilla').bottom > R('.ex-e-meses-cab').top + 0.5 || R('.ex-e-meses').bottom > R('.ex-e-datos').top + 0.5 || R('.ex-e-heroe').bottom > R('#e-rejilla').top,
        ancho: Math.round(rej.firstElementChild.getBoundingClientRect().width), tam: rej.querySelector('img')?.src.match(/-(\w)\.jpg/)[1] };
    });
    ok(m.portadas === n && !m.desborda && !m.solape, `${fmt.padEnd(3)} ${String(n).padStart(3)} libros: alto ${m.alto}, ${m.portadas} portadas de ${m.ancho}px (${m.tam}), desborda=${m.desborda}, solape=${m.solape}`);
  }
  await page.click('#e-formatos [data-formato="916"]'); await page.click('#e-n [data-n="12"]');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: S + '/e4-pagina.png' });
  console.log('Errores JS/consola:', errores.length ? errores : 'ninguno');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
