/**
 * Biblioteca sintética (nada personal) como copia de seguridad, para las pruebas de rendimiento y las
 * medidas: `n` libros, con algo menos de `n` × 1,2 lecturas, sagas, portadas en dos de cada tres y 12 años.
 */
export function syntheticBackup(n: number) {
  const books = []
  const readings = []
  const sagas = ['El archivo de las tormentas', 'Nacidos de la bruma', 'Canción de hielo y fuego', undefined, undefined]
  for (let i = 0; i < n; i++) {
    const status = i % 10 === 0 ? 'reading' : i % 7 === 0 ? 'toRead' : i % 13 === 0 ? 'abandoned' : 'read'
    books.push({
      id: `b${i}`,
      updatedAt: 1,
      deleted: 0,
      editionPinned: false,
      language: 'es',
      title: `Libro número ${i} de la prueba`,
      authors: [`Autora ${i % 120}`],
      pages: 150 + (i % 600),
      coverId: i % 3 === 0 ? undefined : 10000 + i,
      status,
      rating: i % 11,
      notes: '',
      progressUnit: null,
      addedAt: '2015-01-01',
      source: 'manual',
      series: sagas[i % 5],
      seriesIndex: sagas[i % 5] ? String((i % 9) + 1) : undefined,
      countries: [['España', 'Reino Unido', 'Estados Unidos', 'México'][i % 4]],
      enrichedAt: 1,
      originalYear: 1900 + (i % 125),
      genres: { ids: [['fantasy', 'scifi', 'crime', 'essay', 'youngAdult'][i % 5]], source: 'auto' },
    })
    const year = 2015 + (i % 12)
    const month = String((i % 12) + 1).padStart(2, '0')
    if (status === 'read' || status === 'abandoned')
      readings.push({
        id: `r${i}`,
        bookId: `b${i}`,
        start: `${year}-${month}-01`,
        end: `${year}-${month}-20`,
        result: status === 'read' ? 'finished' : 'abandoned',
        progress: [],
        updatedAt: 1,
        deleted: 0,
      })
    if (status === 'reading')
      readings.push({ id: `r${i}`, bookId: `b${i}`, start: '2026-12-01', result: 'ongoing', progress: [], updatedAt: 1, deleted: 0 })
    // Algunas relecturas.
    if (i % 5 === 0 && status === 'read')
      readings.push({
        id: `rr${i}`,
        bookId: `b${i}`,
        start: '2012-03-01',
        end: '2012-03-15',
        result: 'finished',
        progress: [],
        updatedAt: 1,
        deleted: 0,
      })
  }
  return { format: 'incipit-backup', version: 2, exportedAt: '2026-12-21T10:00:00Z', books, readings }
}
