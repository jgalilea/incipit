let lastStamp = 0

/**
 * Marca de tiempo estrictamente creciente (dos escrituras seguidas nunca
 * empatan). Es la hora de cada cambio: `updatedAt` y los relojes por campo de
 * la sincronización (src/sync/merge.ts).
 */
export function stamp(): number {
  const now = Date.now()
  lastStamp = now > lastStamp ? now : lastStamp + 1
  return lastStamp
}
