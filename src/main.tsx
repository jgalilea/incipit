import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/tokens.css'
import './styles/base.css'
import './styles/components.css'
import { App } from './App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { registerServiceWorker } from './pwa'
import { db } from './db/db'
import { releaseWhenFrozen } from './db/lifecycle'

const root = document.getElementById('root')
if (!root) throw new Error('Falta el elemento #root')

createRoot(root).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

registerServiceWorker()
// Con varias pestañas abiertas, la que se congela no puede dejar bloqueada la base de datos.
releaseWhenFrozen(db)
