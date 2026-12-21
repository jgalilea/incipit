// Prototipo del emparejador de la importación de Goodreads contra Open Library.
// Uso: node emparejar.cjs <csv> <salida.json>
// Solo envía título, autor e ISBN. Respuestas en caché en ./cache.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { leer, isbn: limpiaIsbn } = require('./csv.cjs');

// La caché guarda respuestas de búsquedas con tus títulos: va en datos/, fuera de git.
const CACHE = path.resolve(__dirname, '../../datos/importacion-goodreads/cache');
fs.mkdirSync(CACHE, { recursive: true });
const UA = 'Incipit/2.0 (prototipo de importacion)';

async function pide(url) {
  const f = path.join(CACHE, crypto.createHash('sha1').update(url).digest('hex') + '.json');
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  for (let intento = 0; intento < 4; intento++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, redirect: 'follow' });
      if (r.status === 404) { fs.writeFileSync(f, 'null'); return null; }
      if (r.status === 429 || r.status >= 500) { await new Promise(s => setTimeout(s, 2000 * (intento + 1))); continue; }
      const j = await r.json();
      fs.writeFileSync(f, JSON.stringify(j));
      return j;
    } catch (e) { await new Promise(s => setTimeout(s, 1500 * (intento + 1))); }
  }
  throw new Error('fallo ' + url);
}

/* ---------------------------------------------------------- normalizar */
const sinTildes = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
const norm = s => sinTildes(s).toLowerCase().replace(/&/g, ' y ').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const VACIAS = new Set('el la los las un una de del y o a en the of and an to or le les des du et der die das und'.split(' '));
const fichas = s => norm(s).split(' ').filter(w => w && !VACIAS.has(w));

/** Título limpio + saga: "Origen (Robert Langdon, #5)" → Origen / Robert Langdon / 5. */
function partes(titulo) {
  let t = titulo.trim(), saga = null, num = null;
  const m = t.match(/\s*\(([^()]*?),?\s*#\s*([\d.]+(?:-\d+)?)\)\s*$/);
  if (m) { saga = m[1].trim(); num = m[2]; t = t.slice(0, m.index).trim(); }
  t = t.replace(/\s*\((?:[^()]*)\)\s*$/, '').trim();
  return { titulo: t, saga, num };
}

/** Parecido entre títulos (0-1), por fichas compartidas. */
function parecido(a, b) {
  const A = new Set(fichas(a)), B = new Set(fichas(b));
  if (!A.size || !B.size) return 0;
  let comunes = 0; for (const x of A) if (B.has(x)) comunes++;
  return comunes / Math.max(A.size, B.size);
}

const apellido = a => fichas(a).filter(w => w.length > 1).pop() || '';
const mismoAutor = (a, lista) => { const ap = apellido(a); return !!ap && (lista || []).some(x => fichas(x).includes(ap)); };

/** Idioma probable de la edición de Goodreads, por el ISBN. */
function idiomaIsbn(i) {
  if (!i) return null;
  const d = i.length === 10 ? '978' + i : i;
  if (/^97884/.test(d)) return 'es-ES';
  if (/^978(950|987|956|958|607|968|970|980|9945|9962|9972|99905)/.test(d)) return 'es-AM';
  if (/^978[01]|^9798/.test(d)) return 'en';
  if (/^9782/.test(d)) return 'fr';
  if (/^9783/.test(d)) return 'de';
  if (/^978(602|979)|^979/.test(i)) return 'id';
  return 'otro';
}

/** Sin ISBN: ¿el título parece español o inglés? */
function idiomaTitulo(t) {
  const n = ` ${norm(t)} `;
  const es = (n.match(/ (el|la|los|las|del|de|y|un|una|en) /g) || []).length + (/[áéíóúñ¿¡]/i.test(t) ? 2 : 0);
  const en = (n.match(/ (the|of|and|a|in|with|for) /g) || []).length;
  return es > en ? 'es' : en > es ? 'en' : null;
}

/** Idioma de una edición de OL: el marcado o, si falta (muy habitual en
 *  ediciones españolas), deducido del ISBN y del título. */
function esEspanola(e) {
  const langs = (e.languages || []).map(l => l.key);
  if (langs.length) return langs.includes('/languages/spa');
  const i = isbnDe(e);
  const porIsbn = idiomaIsbn(i);
  if (porIsbn === 'es-ES' || porIsbn === 'es-AM') return true;
  if (porIsbn && porIsbn !== 'otro') return false;
  return idiomaTitulo(e.title || '') === 'es';
}

async function edicionesDe(obra) {
  const todas = [];
  for (let off = 0; off < 1200; off += 200) {
    const p = await pide(`https://openlibrary.org${obra}/editions.json?limit=200&offset=${off}`);
    const e = p?.entries || [];
    todas.push(...e);
    if (e.length < 200) break;
  }
  return todas;
}

/* ------------------------------------------------------ edición principal */
const ESPECIAL = /ilustrad|illustrat|gr[aá]fic|graphic|c[oó]mic|biling|\s\/\s|estuche|pack|box\s?set|cofre|colecci[oó]n|omnibus|edici[oó]n especial|aniversario|anniversary|tomos?\s*\d+\s*(a|al|y)\s*\d+|vol(umen)?\.?\s*\d+\s*-\s*\d+|trilog[ií]a completa/i;
const digital = f => /ebook|kindle|electr|digital|audio|mp3|cd|epub/i.test(f || '');
const anio = s => Number(String(s || '').match(/\d{4}/)?.[0]) || 0;
const isbnDe = e => e.isbn_13?.[0] || e.isbn_10?.[0] || '';

function puntuaEdicion(e, tituloComun) {
  const motivos = [];
  let p = 0;
  const i = isbnDe(e);
  if (/^97884|^84/.test(i)) { p += 3; motivos.push('España'); }
  if (e.covers?.[0] > 0) { p += 3; } else motivos.push('sin portada');
  if (e.isbn_13?.length) p += 2;
  if (e.number_of_pages) p += 1;
  if (digital(e.physical_format)) { p -= 3; motivos.push('digital'); } else p += 1;
  const textoEd = `${e.title || ''} ${e.subtitle || ''} ${e.edition_name || ''}`;
  if (ESPECIAL.test(textoEd)) { p -= 4; motivos.push('especial'); }
  if (tituloComun && parecido(e.title || '', tituloComun) >= 0.99) p += 2;
  if (anio(e.publish_date) >= 2010) p += 1;
  return { p, motivos };
}

/** El título en español más repetido entre las ediciones: el «canónico». */
function tituloMasComun(eds) {
  const c = {};
  for (const e of eds) { const k = norm(e.title); if (k) c[k] = [(c[k]?.[0] || 0) + 1, e.title]; }
  return Object.values(c).sort((a, b) => b[0] - a[0])[0]?.[1] || null;
}

/* ------------------------------------------------------------- emparejar */
async function obraPorIsbn(i) {
  const ed = await pide(`https://openlibrary.org/isbn/${i}.json`);
  const w = ed?.works?.[0]?.key;
  return w ? { obra: w, edicionGR: ed } : null;
}

async function obraPorBusqueda(titulo, autor, anioOriginal) {
  const q = `${titulo} ${autor}`.replace(/[":()[\]{}^~*?\\]/g, ' ');
  // lang=es: cada obra trae además su edición en español que mejor encaja,
  // para comparar «El imperio final» con su título español y no con «The Final Empire».
  const s = await pide(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&lang=es&fields=key,title,author_name,first_publish_year,edition_count,editions,editions.title&limit=8`);
  const docs = s?.docs || [];
  let mejor = null;
  for (const d of docs) {
    const pt = Math.max(parecido(titulo, d.title || ''), ...(d.editions?.docs || []).map(e => parecido(titulo, e.title || '')));
    const pa = mismoAutor(autor, d.author_name) ? 1 : 0;
    const py = anioOriginal && d.first_publish_year ? (Math.abs(anioOriginal - d.first_publish_year) <= 1 ? 0.2 : 0) : 0;
    const total = pt * 2 + pa * 1.5 + py + Math.min(d.edition_count || 0, 50) / 500;
    if (!mejor || total > mejor.total) mejor = { d, pt, pa, total };
  }
  if (!mejor) return null;
  return { obra: mejor.d.key, tituloObra: mejor.d.title, pt: mejor.pt, pa: mejor.pa };
}

async function emparejaFila(x) {
  const { titulo, saga, num } = partes(x.Title);
  const autor = x.Author.replace(/\s+/g, ' ');
  const isbn = limpiaIsbn(x.ISBN13) || limpiaIsbn(x.ISBN);
  const idiomaGR = idiomaIsbn(isbn) || (idiomaTitulo(titulo) === 'es' ? 'es?' : idiomaTitulo(titulo) === 'en' ? 'en?' : '?');
  const r = { titulo: x.Title, autor, formato: x.Binding, isbn, idiomaGR, estante: x['Exclusive Shelf'], saga, num };

  let via = null, obra = null, pt = null, pa = null;
  if (isbn) { const o = await obraPorIsbn(isbn); if (o) { obra = o.obra; via = 'isbn'; } }
  if (!obra) {
    const o = await obraPorBusqueda(titulo, autor, Number(x['Original Publication Year']) || 0);
    if (o) { obra = o.obra; via = isbn ? 'búsqueda (ISBN no está en OL)' : 'búsqueda'; pt = o.pt; pa = o.pa; }
  }
  if (!obra) return { ...r, resultado: 'sin encontrar' };

  const w = await pide(`https://openlibrary.org${obra}.json`);
  r.obra = { key: obra, titulo: w?.title };
  // Comprobación: el autor de la obra debe coincidir (por apellido), también
  // con sus nombres alternativos (Достоевский → Dostoevsky, Dostoievski…).
  const fichasAutor = await Promise.all((w?.authors || []).slice(0, 3).map(a => a?.author?.key).filter(Boolean)
    .map(k => pide(`https://openlibrary.org${k}.json`).catch(() => null)));
  const nombres = fichasAutor.filter(Boolean).flatMap(a => [a.name, a.personal_name, a.fuller_name, ...(a.alternate_names || [])]).filter(Boolean);
  r.obra.autores = fichasAutor.filter(Boolean).map(a => a.name);
  // Obra sin autor enlazado (frecuente en ediciones españolas sueltas): si se
  // llegó por ISBN, el ISBN ya es prueba suficiente.
  const autorOk = mismoAutor(autor, nombres) || mismoAutor(autor, [w?.by_statement || '']) || (via === 'isbn' && !nombres.length);

  const eds = await edicionesDe(obra);
  const es = eds.filter(esEspanola);
  r.ediciones = eds.length; r.edicionesEs = es.length;
  const comun = tituloMasComun(es);
  const ranking = es.map(e => ({ e, ...puntuaEdicion(e, comun) })).sort((a, b) => b.p - a.p || anio(b.e.publish_date) - anio(a.e.publish_date));
  const ficha = ({ e, p, motivos }) => ({
    titulo: e.title, editorial: e.publishers?.[0], anio: anio(e.publish_date) || null, isbn: isbnDe(e) || null,
    paginas: e.number_of_pages || null, portada: e.covers?.[0] > 0 ? e.covers[0] : null, formato: e.physical_format || null,
    puntos: p, avisos: motivos,
  });
  if (ranking[0]) r.principal = ficha(ranking[0]);
  // Se guardan las candidatas para poder unificar la editorial de una saga.
  r.candidatas = ranking.slice(0, 12).map(ficha);

  // Confianza
  let confianza;
  if (!autorOk) confianza = 'baja';
  else if (via === 'isbn') confianza = 'alta';
  else confianza = pt >= 0.99 ? 'alta' : pt >= 0.6 ? 'media' : 'baja';
  // Volúmenes de una saga: si el número no aparece en el título de la obra, puede ser otro tomo.
  if (num && confianza !== 'baja' && !new RegExp(`\\b${num.split('.')[0]}\\b`).test(`${w?.title} ${r.principal?.titulo || ''}`) && via !== 'isbn') confianza = 'media';
  return { ...r, via, autorOk, confianza, resultado: r.principal ? 'con edición española' : 'sin edición española' };
}

(async () => {
  const [csv, salida] = process.argv.slice(2);
  const { filas } = leer(csv);
  const res = new Array(filas.length);
  let i = 0, hechos = 0;
  const t0 = Date.now();
  async function trabajador() {
    while (i < filas.length) {
      const k = i++;
      try { res[k] = await emparejaFila(filas[k]); } catch (e) { res[k] = { titulo: filas[k].Title, autor: filas[k].Author, resultado: 'error', error: String(e) }; }
      if (++hechos % 25 === 0) console.error(`${hechos}/${filas.length} (${Math.round((Date.now() - t0) / 1000)} s)`);
    }
  }
  await Promise.all(Array.from({ length: 4 }, trabajador));

  // Sagas: todos los tomos con la misma editorial cuando se pueda. Se elige
  // la editorial que más tomos cubre y, en cada tomo, su mejor edición de
  // esa editorial (si la tiene).
  // El sello entre paréntesis manda: «Penguin Random House (Nova)» → nova.
  const editorial = s => {
    const dentro = (s || '').match(/\(([^)]+)\)/)?.[1];
    return norm(dentro || s || '').replace(/\b(editorial|ediciones|edicions|grupo|s ?a|s ?l|sa|sl|mexico|argentina|espana|publishing|group|inc|ltd)\b/g, ' ').trim().split(/\s+/)[0] || '';
  };
  // Solo cuentan las candidatas casi tan buenas como la elegida (sin perder
  // país, portada ni formato): unificar no puede empeorar un tomo.
  const cercanas = t => t.candidatas.filter(c => c.puntos >= t.principal.puntos - 1);
  const porSaga = {};
  for (const x of res) if (x?.saga && x.candidatas?.length) (porSaga[norm(x.saga)] ||= []).push(x);
  for (const tomos of Object.values(porSaga)) {
    if (tomos.length < 2) continue;
    const cobertura = {};
    for (const t of tomos) for (const ed of new Set(cercanas(t).map(c => editorial(c.editorial)).filter(Boolean))) cobertura[ed] = (cobertura[ed] || 0) + 1;
    const [ganadora, n] = Object.entries(cobertura).sort((a, b) => b[1] - a[1])[0] || [];
    if (!ganadora || n < 2) continue;
    for (const t of tomos) {
      const c = cercanas(t).find(c => editorial(c.editorial) === ganadora);
      if (c && editorial(t.principal?.editorial) !== ganadora) { t.principalAntes = t.principal; t.principal = c; t.unificadaSaga = ganadora; }
    }
  }
  fs.writeFileSync(salida, JSON.stringify(res, null, 1));
  console.error(`hecho: ${filas.length} libros en ${Math.round((Date.now() - t0) / 1000)} s`);
})();
