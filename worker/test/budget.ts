/**
 * Ajuste del presupuesto de CPU (worker/cpu.test.ts) a la máquina que lo mide.
 *
 * En local el límite es el de siempre. En CI (las máquinas de GitHub son más lentas) se multiplica por
 * lo que tarda allí una carga fija, comparado con lo que tarda en la máquina donde se calibró: una
 * máquina más lenta no falla por serlo, pero el código que gaste más CPU sigue fallando.
 */

/** Lo que tarda `referenceWork` en el equipo de desarrollo (i5-12450H, núcleo de rendimiento, Node 24). */
export const BASE_REFERENCE_MS = 1.75

/** Tope del ajuste: una medida disparatada de la referencia no puede dar el presupuesto por bueno. */
export const MAX_SCALE = 3

export function cpuBudget(baseMs: number, referenceMs: number, ci: boolean): number {
  if (!ci || !Number.isFinite(referenceMs)) return baseMs
  // Nunca baja del límite de siempre, aunque la máquina sea más rápida.
  return baseMs * Math.min(MAX_SCALE, Math.max(1, referenceMs / BASE_REFERENCE_MS))
}

const DATA = Array.from({ length: 60 }, (_, i) => ({
  id: `r${i}`,
  title: `Título de referencia ${i}`,
  notes: 'n'.repeat(600),
  clocks: Object.fromEntries(Array.from({ length: 30 }, (_, k) => [`campo${k}`, 1000 + k])),
}))

/**
 * Carga fija, del estilo de lo que hace el servidor (JSON y recorrer claves). No usa código de la app:
 * si el Worker se vuelve más lento, la referencia no cambia con él. Cambiarla obliga a volver a calibrar.
 */
function referenceWork(): number {
  let n = 0
  for (let r = 0; r < 6; r++) {
    const back = JSON.parse(JSON.stringify(DATA)) as typeof DATA
    for (const x of back) n += Object.keys(x.clocks).sort().join(',').length + JSON.stringify(x).length
  }
  return n
}

/** La mediana de varias veces, tras calentar, con el mismo reloj de CPU que las pruebas. */
export function measureReference(cpuNow: () => number, times = 15): number {
  for (let i = 0; i < 3; i++) referenceWork()
  const out: number[] = []
  for (let i = 0; i < times; i++) {
    const t0 = cpuNow()
    referenceWork()
    out.push(cpuNow() - t0)
  }
  return out.sort((a, b) => a - b)[Math.floor(out.length / 2)]!
}
