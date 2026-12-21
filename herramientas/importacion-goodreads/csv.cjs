// Parser CSV (mismo algoritmo que la v1) + normalización de una fila de Goodreads.
const fs = require('fs');
function parseCsv(text) {
  const rows = []; let row = [], field = '', q = false; const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++ } else q = false } else field += c }
    else if (c === '"') q = true; else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(field); field = ''; if (row.some(v => v !== '')) rows.push(row); row = [] }
    else field += c }
  row.push(field); if (row.some(v => v !== '')) rows.push(row); return rows;
}
function leer(ruta) {
  const rows = parseCsv(fs.readFileSync(ruta, 'utf8'));
  const h = rows[0].map(x => x.trim());
  return { cabecera: h, filas: rows.slice(1).map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] ?? '').trim()]))) };
}
const isbn = v => { const d = (v || '').replace(/^="?|"?$/g, '').trim(); return /^\d{9}[\dXx]$|^\d{13}$/.test(d) ? d : '' };
module.exports = { leer, isbn };
