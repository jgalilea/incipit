/**
 * Selector de orden: como el control segmentado, pero al tocar otra vez el
 * orden activo se invierte (más recientes ↔ más antiguos, A–Z ↔ Z–A…). Una
 * flecha indica el sentido: ↑ ascendente, ↓ descendente.
 */
export interface SortOption<T extends string> {
  value: T
  label: string
  /** Sentido por defecto (si no se puede invertir, se omite). */
  dir?: 'asc' | 'desc'
  /** Cómo se lee cada sentido, para lectores de pantalla: [ascendente, descendente]. */
  says?: readonly [string, string]
}

export function SortControl<T extends string>({
  options,
  value,
  reversed,
  onChange,
  label,
}: {
  options: readonly SortOption<T>[]
  value: T
  reversed: boolean
  onChange: (value: T, reversed: boolean) => void
  label: string
}) {
  return (
    <div className="segmented segmented-small sort-control" role="group" aria-label={label}>
      {options.map((o) => {
        const active = o.value === value
        const dir = o.dir && (reversed ? (o.dir === 'asc' ? 'desc' : 'asc') : o.dir)
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            aria-label={active && dir && o.says ? `${o.label}, ${o.says[dir === 'asc' ? 0 : 1]}` : undefined}
            title={active && dir ? 'Toca otra vez para invertir el orden' : undefined}
            onClick={() => onChange(o.value, active && !!o.dir ? !reversed : false)}
          >
            {o.label}
            {active && dir && (
              <span className="sort-dir" aria-hidden="true">
                {dir === 'asc' ? '↑' : '↓'}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
