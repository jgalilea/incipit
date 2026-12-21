/**
 * Control segmentado: botones pegados con el elegido en negativo.
 * `variant="wide"` es la versión grande de la ficha (los cuatro estados).
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  variant = 'small',
}: {
  options: readonly { value: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
  variant?: 'small' | 'wide'
}) {
  return (
    <div className={`segmented segmented-${variant}`} role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
