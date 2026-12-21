const r = require(process.argv[2]); const filtro = process.argv[3];
const P = x => x.principal ? `${x.principal.titulo} · ${x.principal.editorial ?? '?'} ${x.principal.anio ?? ''} · ${x.principal.isbn ?? 'sin ISBN'}${x.principal.portada ? '' : ' · SIN PORTADA'}${x.principal.avisos.filter(a => a !== 'España').length ? ' · ' + x.principal.avisos.filter(a => a !== 'España').join('+') : ''}` : '—';
const sel = {
  manga: x => /Inoue|Urasawa|Otomo/.test(x.autor),
  fallos: x => ['sin encontrar', 'error'].includes(x.resultado),
  baja: x => x.confianza === 'baja',
  media: x => x.confianza === 'media',
  sinEs: x => x.resultado === 'sin edición española' && !/Inoue|Urasawa|Otomo/.test(x.autor),
}[filtro];
for (const x of r.filter(sel)) console.log(`[${x.idiomaGR}|${x.via ?? '-'}|${x.confianza ?? '-'}${x.autorOk === false ? '|AUTOR≠' : ''}] ${x.titulo} — ${x.autor}\n     obra: ${x.obra ? `${x.obra.titulo} (${(x.obra.autores || []).join(', ')}) ${x.obra.key}` : x.error ?? '—'} · eds ${x.ediciones ?? '-'}/${x.edicionesEs ?? '-'} es\n     principal: ${P(x)}`);
