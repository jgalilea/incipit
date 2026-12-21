const r = require(process.argv[2]);
const cuenta = f => { const m = {}; for (const x of r) { const k = f(x); m[k] = (m[k] || 0) + 1 } return Object.entries(m).sort((a, b) => b[1] - a[1]) };
console.log('Resultado:', JSON.stringify(cuenta(x => x.resultado)));
console.log('Vía:', JSON.stringify(cuenta(x => x.via || '-')));
console.log('Confianza:', JSON.stringify(cuenta(x => x.confianza || '-')));
console.log('Autor comprobado:', JSON.stringify(cuenta(x => String(x.autorOk))));
console.log('Idioma edición GR:', JSON.stringify(cuenta(x => x.idiomaGR)));
const conEs = r.filter(x => x.principal);
console.log('Principal: con portada', conEs.filter(x => x.principal.portada).length, '/', conEs.length, '· de España', conEs.filter(x => /^97884|^84/.test(x.principal.isbn || '')).length, '· con ISBN', conEs.filter(x => x.principal.isbn).length, '· con páginas', conEs.filter(x => x.principal.paginas).length, '· con avisos', conEs.filter(x => x.principal.avisos.length).length);
console.log('Avisos de la principal:', JSON.stringify(cuenta(x => x.principal ? x.principal.avisos.join('+') || 'ninguno' : '-')));
console.log('\nPor autor (con ed. española / total):');
const a = {}; for (const x of r) { const k = x.autor; a[k] = a[k] || [0, 0]; a[k][1]++; if (x.principal) a[k][0]++ }
console.log(Object.entries(a).sort((p, q) => q[1][1] - p[1][1]).slice(0, 20).map(([k, [e, t]]) => `${k} ${e}/${t}`).join(' · '));
