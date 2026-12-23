/** Botón «×» para cerrar un panel desplegado (detalle de un resultado, lista de ediciones). */
export function CloseButton({ label, onClick, className = '' }: { label: string; onClick: () => void; className?: string }) {
  return (
    <button type="button" className={`close-x ${className}`} aria-label={label} title={label} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" fill="none" />
      </svg>
    </button>
  )
}
