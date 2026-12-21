import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../strings'

export interface ToastInput {
  message: string
  /** Si se da, el aviso lleva «Deshacer». */
  undo?: () => unknown
  /** Texto de la acción, si no es «Deshacer». */
  actionLabel?: string
  /** Milisegundos (6 s por defecto; 0 = hasta que se cierre). */
  duration?: number
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => undefined)

export const useToast = () => useContext(ToastContext)

/** Aviso abajo de la pantalla, con «Deshacer». Se anuncia a los lectores de pantalla. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<(ToastInput & { key: number }) | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const show = useCallback((input: ToastInput) => {
    clearTimeout(timer.current)
    setToast({ ...input, key: Date.now() })
    const ms = input.duration ?? 6000
    if (ms) timer.current = setTimeout(() => setToast(null), ms)
  }, [])

  useEffect(() => () => clearTimeout(timer.current), [])

  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {toast && (
          <div className="toast" key={toast.key}>
            <span>{toast.message}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={async () => {
                  clearTimeout(timer.current)
                  setToast(null)
                  await toast.undo!()
                }}
              >
                {toast.actionLabel ?? t.undo}
              </button>
            )}
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
