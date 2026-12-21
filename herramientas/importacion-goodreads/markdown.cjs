const fs = require('fs');
const r = require(process.argv[2]);
const ED = x => x.principal ? `${x.principal.titulo} · ${x.principal.editorial ?? '¿editorial?'}${x.principal.anio ? ' ' + x.principal.anio : ''}${x.principal.isbn ? ' · ' + x.principal.isbn : ''}${x.principal.portada ? '' : ' · ⚠ sin portada'}${x.unificadaSaga ? ' · (unificada con la saga)' : ''}` : '—';
const IDIOMA = { 'es-ES': 'español (España)', 'es-AM': 'español (América)', en: 'inglés', 'en?': 'inglés (por el título)', fr: 'francés', de: 'alemán', id: 'indonesio', 'es?': 'español (por el título)', '?': '¿?' };
const grupo = x => x.saga ? x.saga.replace(/\s+/g, ' ') : (/(Slam Dunk|20th Century Boys|Akira|Ronin|Nailbiter|Bloodborne|Incal)/i.exec(x.titulo)?.[1] ?? null);
let md = `# Importación de Goodreads — prueba con tu biblioteca\n\n310 libros, emparejados contra Open Library (prototipo, 21-12-2026).\n\n`;
const fila = x => `| ${x.titulo.replace(/\|/g, '/')} | ${x.autor} | ${IDIOMA[x.idiomaGR] ?? x.idiomaGR ?? ''} | ${x.confianza ?? '—'} | ${ED(x).replace(/\|/g, '/')} |`;
const tabla = (titulo, lista, nota = '') => { md += `## ${titulo} (${lista.length})\n\n${nota}${nota ? '\n\n' : ''}| Goodreads | Autor | Edición en Goodreads | Confianza | Edición principal elegida |\n|---|---|---|---|---|\n${lista.map(fila).join('\n')}\n\n`; };
tabla('Sin encontrar', r.filter(x => x.resultado === 'sin encontrar' || x.resultado === 'error'), 'Ni por ISBN ni por título y autor. En la app quedarían con los datos de Goodreads y portada tipográfica, para revisar.');
tabla('Encontrados pero sin edición española en Open Library', r.filter(x => x.resultado === 'sin edición española'));
tabla('Confianza media o baja', r.filter(x => x.principal && ['media', 'baja'].includes(x.confianza)), 'Encontrados por búsqueda, sin ISBN que lo confirme: los que la app mandaría a «Revisar».');
tabla('Confianza alta', r.filter(x => x.principal && x.confianza === 'alta'));
fs.writeFileSync(process.argv[3], md);
// Resumen por saga de lo que Goodreads tiene en otro idioma
const otros = r.filter(x => !/^es/.test(x.idiomaGR || ''));
const g = {};
for (const x of otros) { const k = grupo(x) ?? `${x.titulo} — ${x.autor}`; (g[k] ||= []).push(x); }
console.log(`Libros con edición de Goodreads en otro idioma: ${otros.length}, en ${Object.keys(g).length} grupos (sagas o libros sueltos)\n`);
for (const [k, l] of Object.entries(g).sort((a, b) => b[1].length - a[1].length)) {
  const idiomas = [...new Set(l.map(x => IDIOMA[x.idiomaGR] ?? x.idiomaGR))].join(', ');
  const es = l.filter(x => x.principal).length;
  console.log(`${String(l.length).padStart(3)} · ${k.slice(0, 60).padEnd(60)} · en Goodreads: ${idiomas.padEnd(32)} · con ed. española: ${es}/${l.length}`);
}
