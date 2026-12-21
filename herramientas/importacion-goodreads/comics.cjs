const fs = require('fs'), path = require('path'), crypto = require('crypto');
const r = require(process.argv[2]);
const cache = url => { const f = path.resolve(__dirname, '../../datos/importacion-goodreads/cache', crypto.createHash('sha1').update(url).digest('hex') + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; };
const RE_TEMA = /\b(comic|comics|cómic|cómics|graphic novel|novela gr[aá]fica|manga|bande dessin|bd\b|historietas?|cartoons|strips)/i;
const RE_TITULO = /\b(vol\.|volume|tome|band|tomo)\s*\d+|#\d+:/i;
const RE_FORMATO = /album|board book|comic/i;
let fuentes = { tema: 0, titulo: 0, formato: 0 };
for (const x of r) {
  const w = x.obra ? cache(`https://openlibrary.org${x.obra.key}.json`) : null;
  const temas = (w?.subjects || []).join(' | ');
  const porTema = RE_TEMA.test(temas), porTitulo = RE_TITULO.test(x.titulo), porFormato = RE_FORMATO.test(x.formato || '');
  x.comic = porTema || porFormato || (porTitulo && !/(Saga|Ciclo|Crónica|Archivo|Chronicle|Cantos|Diaries|Files)/i.test(x.titulo));
  x.comicPor = [porTema && 'temas', porTitulo && 'título', porFormato && 'formato'].filter(Boolean).join('+');
  if (porTema) fuentes.tema++; if (porTitulo) fuentes.titulo++; if (porFormato) fuentes.formato++;
}
const comics = r.filter(x => x.comic), libros = r.filter(x => !x.comic);
console.log(`Detectados como cómic/manga: ${comics.length} (por temas ${fuentes.tema}, título ${fuentes.titulo}, formato ${fuentes.formato})`);
const g = {}; for (const x of comics) { const k = x.autor; g[k] = (g[k] || 0) + 1; }
console.log('  por autor:', Object.entries(g).sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} ${n}`).join(' · '));
console.log('  ¿falsos positivos? (marcados por un solo indicio débil):');
for (const x of comics.filter(x => x.comicPor === 'título' || (x.comicPor === 'temas' && !/Inoue|Urasawa|Otomo|Miller|Williamson|Kot|Jodorowsky|Corbeyran/.test(x.autor)))) console.log(`    ${x.titulo} — ${x.autor} [${x.comicPor}]`);
const cuenta = (l, f) => { const m = {}; for (const x of l) { const k = f(x); m[k] = (m[k] || 0) + 1 } return m };
console.log(`\nSOLO LIBROS (${libros.length}):`, JSON.stringify(cuenta(libros, x => x.resultado)), '· confianza', JSON.stringify(cuenta(libros, x => x.confianza || '-')));
const ok = libros.filter(x => x.principal);
console.log(`  con edición española: ${ok.length}/${libros.length} = ${Math.round(100 * ok.length / libros.length)} % · con portada ${ok.filter(x => x.principal.portada).length}/${ok.length} · de España ${ok.filter(x => /^97884|^84/.test(x.principal.isbn || '')).length}/${ok.length}`);
console.log('  sin edición española / sin encontrar (libros):');
for (const x of libros.filter(x => !x.principal)) console.log(`    [${x.resultado}] ${x.titulo} — ${x.autor}`);
fs.writeFileSync(process.argv[2].replace('.json', '-comics.json'), JSON.stringify(r, null, 1));
