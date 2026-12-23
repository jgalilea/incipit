/**
 * Al congelarse la pestaña (Android la manda a segundo plano, o la caché de ida
 * y vuelta del navegador), la app suelta la base de datos para no bloquear a las
 * demás pestañas; al volver, Dexie la abre sola.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type Dexie from 'dexie'
import { releaseWhenFrozen } from './lifecycle'

afterEach(() => vi.unstubAllGlobals())

describe('soltar la base de datos al congelarse', () => {
  it('en «freeze» y en «pagehide» hacia la caché, la cierra dejando que se vuelva a abrir sola', () => {
    const onDocument: Record<string, () => void> = {}
    const onWindow: Record<string, (e: Event) => void> = {}
    vi.stubGlobal('document', { addEventListener: (t: string, fn: () => void) => void (onDocument[t] = fn) })
    vi.stubGlobal('addEventListener', (t: string, fn: (e: Event) => void) => void (onWindow[t] = fn))
    let open = true
    const close = vi.fn(() => void (open = false))
    releaseWhenFrozen({ isOpen: () => open, close } as unknown as Dexie)

    onDocument.freeze!()
    expect(close).toHaveBeenCalledWith({ disableAutoOpen: false })
    // Ya cerrada: no la vuelve a cerrar.
    onDocument.freeze!()
    expect(close).toHaveBeenCalledTimes(1)

    open = true
    // Una página que se va del todo (sin caché) no necesita nada.
    onWindow.pagehide!(Object.assign(new Event('pagehide'), { persisted: false }))
    expect(close).toHaveBeenCalledTimes(1)
    onWindow.pagehide!(Object.assign(new Event('pagehide'), { persisted: true }))
    expect(close).toHaveBeenCalledTimes(2)
  })

  it('sin document (fuera del navegador) no hace nada', () => {
    const close = vi.fn()
    releaseWhenFrozen({ isOpen: () => true, close } as unknown as Dexie)
    expect(close).not.toHaveBeenCalled()
  })
})
