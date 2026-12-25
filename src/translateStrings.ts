/**
 * Textos de la traducción de sinopsis. Aparte de strings.ts porque ese va entero en el JS del
 * arranque, que tiene un presupuesto (120 KB).
 */
export const translateText = {
  translate: 'Traducir al español',
  original: 'Ver el original',
  translating: 'Traduciendo…',
  downloading: (loaded: number) => `Descargando el traductor del navegador: ${Math.round(loaded * 100)} %`,
  label: 'Traducción automática',
  partial: 'solo el principio',
  retry: 'Reintentar',
  errors: {
    aiLimit: 'Se ha alcanzado el límite de traducciones de hoy. Vuelve a probar mañana.',
    tooMany: 'Demasiadas traducciones seguidas. Prueba en un minuto.',
    offline: 'Sin conexión: no se puede traducir ahora.',
    failed: 'No se ha podido traducir.',
  },
}
