const { leer, isbn } = require('./csv.cjs');
const { filas } = leer(process.argv[2]);
const porAutor = {}; for (const x of filas) porAutor[x.Author] = (porAutor[x.Author] || 0) + 1;
console.log('Autores con más libros:', Object.entries(porAutor).sort((a, b) => b[1] - a[1]).slice(0, 18).map(([a, n]) => `${a} (${n})`).join(' · '));
console.log('\nSIN ISBN:');
for (const x of filas.filter(x => !isbn(x.ISBN13) && !isbn(x.ISBN))) console.log(`  [${x.Binding || '-'}] ${x.Title} — ${x.Author} · ${x.Publisher || '?'} ${x['Year Published'] || ''}`);
console.log('\nISBN NO ESPAÑOL (no 978-84 ni 84-):');
for (const x of filas.filter(x => { const i = isbn(x.ISBN13) || isbn(x.ISBN); return i && !/^97884|^84/.test(i) })) console.log(`  ${(isbn(x.ISBN13) || isbn(x.ISBN))} [${x.Binding}] ${x.Title} — ${x.Author}`);
