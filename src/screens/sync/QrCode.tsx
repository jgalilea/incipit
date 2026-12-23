import { encode } from 'uqr'

/**
 * Código QR (siempre negro sobre blanco, para que se lea con cualquier tema).
 * Un solo `path` con un cuadrado por módulo: nítido a cualquier tamaño.
 */
export function QrCode({ text, label }: { text: string; label: string }) {
  // Con 4 módulos de margen en blanco, como pide el estándar (con menos, algunas cámaras no lo leen).
  const { data, size } = encode(text, { ecc: 'M', border: 4 })
  let d = ''
  data.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) d += `M${x} ${y}h1v1h-1z`
    }),
  )
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <path d={d} fill="#0b0b0b" />
    </svg>
  )
}
