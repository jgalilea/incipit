import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { RATING_WORDS, clampRating, ratingText } from '../lib/rating'
import { t } from '../strings'

/**
 * Puntuación con subrayado geométrico (referencia: bocetos/comun/puntuacion.js).
 * Un deslizante accesible: tocar, arrastrar o teclado (flechas, Inicio/Fin,
 * Retroceso o Supr para quitarla). El botón «Quitar» va fuera del control,
 * como hermano: un slider no puede contener otro botón.
 */
export function Rating({
  value,
  onChange,
  size = 'l',
  label = t.book.yourRating,
  removable = false,
  showWord = true,
}: {
  value: number
  onChange?: (v: number) => void
  size?: 'l' | 'm' | 's'
  label?: string
  removable?: boolean
  showWord?: boolean
}) {
  // Valor local inmediato: el guardado es asíncrono y dos pulsaciones
  // seguidas no pueden calcularse sobre el valor antiguo.
  const [v, setV] = useState(clampRating(value))
  useEffect(() => setV(clampRating(value)), [value])
  const ref = useRef<HTMLSpanElement>(null)
  const dragging = useRef(false)
  const interactive = !!onChange

  const set = (next: number) => {
    const c = clampRating(next)
    if (c === v) return
    setV(c)
    onChange?.(c)
  }

  const fromPointer = (e: PointerEvent) => {
    const track = ref.current?.querySelector('.rating-track')?.getBoundingClientRect()
    if (!track) return v
    return Math.max(1, Math.min(10, Math.ceil(((e.clientX - track.left) / track.width) * 10)))
  }

  const keys: Record<string, number> = {
    ArrowRight: v + 1,
    ArrowUp: v + 1,
    ArrowLeft: v - 1,
    ArrowDown: v - 1,
    Home: 1,
    End: 10,
    Backspace: 0,
    Delete: 0,
  }

  const content = (
    <span className="rating-track">
      <span className="rating-mark" style={{ '--v': v } as React.CSSProperties} />
      {showWord && <span className="rating-word">{RATING_WORDS[v]}</span>}
    </span>
  )

  if (!interactive) {
    return (
      <span className={`rating rating-${size}`} role="img" aria-label={ratingText(v)}>
        {content}
      </span>
    )
  }

  return (
    <>
      <span
        ref={ref}
        className={`rating rating-${size}`}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={v}
        aria-valuetext={ratingText(v)}
        onPointerDown={(e) => {
          dragging.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          set(fromPointer(e))
        }}
        onPointerMove={(e) => dragging.current && set(fromPointer(e))}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
        onKeyDown={(e: KeyboardEvent) => {
          if (e.key in keys) {
            e.preventDefault()
            set(keys[e.key]!)
          }
        }}
      >
        {content}
      </span>
      {removable && (
        <button
          type="button"
          className="rating-remove"
          aria-label={t.book.removeRating}
          title={t.book.removeRating}
          disabled={!v}
          // visibility y no display, para que no salte el maquetado
          style={{ visibility: v ? 'visible' : 'hidden' }}
          onClick={() => {
            set(0)
            ref.current?.focus()
          }}
        >
          ×
        </button>
      )}
    </>
  )
}
