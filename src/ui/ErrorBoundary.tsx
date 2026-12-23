import { Component, type ReactNode } from 'react'

/**
 * Si una pantalla falla al pintarse, en vez de quedarse en blanco (y, si la
 * causa son datos guardados, en blanco en cada arranque) se explica y se
 * ofrece salir: recargar, volver a la biblioteca o guardar una copia de los
 * datos. `resetKey`: al cambiar (otra pantalla), se vuelve a intentar.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { error: Error | null; key?: string }> {
  override state: { error: Error | null; key?: string } = { error: null, key: this.props.resetKey }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  static getDerivedStateFromProps(props: { resetKey?: string }, state: { error: Error | null; key?: string }) {
    return props.resetKey !== state.key ? { error: null, key: props.resetKey } : null
  }

  override componentDidCatch(error: Error) {
    console.error(error)
  }

  override render() {
    const { error } = this.state
    if (!error) return this.props.children
    // Tras una actualización, una pantalla de la versión anterior puede no estar ya en el servidor: se arregla recargando.
    const stale = /dynamically imported module|Importing a module script failed|Failed to fetch/i.test(error.message)
    return (
      <main className="screen error-screen" role="alert">
        <h1 className="page-title">Algo ha fallado</h1>
        <p>
          {stale
            ? 'Hay una versión nueva de Incipit y esta pantalla no se ha podido cargar. Recarga para seguir.'
            : 'Esta pantalla no se ha podido mostrar. Tus datos siguen guardados en el dispositivo.'}
        </p>
        <p className="note">{error.message}</p>
        <div className="actions">
          <button type="button" className="btn btn-solid" onClick={() => location.reload()}>
            Recargar
          </button>
          <a className="btn" href="/">
            Volver a la biblioteca
          </a>
          <button
            type="button"
            className="btn"
            onClick={() =>
              void import('../backup/backup').then((m) => m.downloadBackup()).catch(() => alert('No se ha podido guardar la copia.'))
            }
          >
            Guardar una copia de mis datos
          </button>
        </div>
      </main>
    )
  }
}
