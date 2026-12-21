import { lazy, Suspense, useEffect, useState } from 'react'
import { useSettings } from './db/hooks'
import { applyAppearance } from './lib/appearance'
import { applyUpdate, UPDATE_EVENT } from './pwa'
import { useRoute, type Route } from './router'
import { Library } from './screens/library/Library'
import { db } from './db/db'
import { t } from './strings'
import { TabBar } from './ui/TabBar'
import { ToastProvider } from './ui/Toast'

// Al arrancar solo hace falta la Biblioteca: el resto se carga bajo demanda
// (y el service worker lo tiene precargado, así que sin conexión también va).
const BookDetail = lazy(() => import('./screens/book/BookDetail').then((m) => ({ default: m.BookDetail })))
const Shelf = lazy(() => import('./screens/shelf/Shelf').then((m) => ({ default: m.Shelf })))
const Search = lazy(() => import('./screens/search/Search').then((m) => ({ default: m.Search })))
const Settings = lazy(() => import('./screens/settings/Settings').then((m) => ({ default: m.Settings })))
const Summary = lazy(() => import('./screens/summary/Summary').then((m) => ({ default: m.Summary })))
const Import = lazy(() => import('./screens/import/Import').then((m) => ({ default: m.Import })))
const Review = lazy(() => import('./screens/import/Review').then((m) => ({ default: m.Review })))
const ManualAdd = lazy(() => import('./screens/book/ManualAdd').then((m) => ({ default: m.ManualAdd })))

/** Arranca la cola de emparejamiento solo si hay algo pendiente (así no se carga el catálogo sin necesidad). */
async function resumeMatching() {
  if (await db.books.where('match.state').equals('pending').count()) {
    const { startMatchQueue } = await import('./import/queue')
    void startMatchQueue()
  }
}

const TITLES: Partial<Record<Route['name'], string>> = {
  search: 'Buscar',
  settings: 'Ajustes',
  summary: 'Resumen',
  import: 'Importar de Goodreads',
  review: 'Revisar la importación',
  manual: 'Añadir a mano',
}

function Screen({ route }: { route: Route }) {
  switch (route.name) {
    case 'library':
      return <Library />
    case 'shelf':
      return <Shelf status={route.status} />
    case 'book':
      return <BookDetail key={route.id} id={route.id} />
    case 'search':
      return <Search initial={route.q} />
    case 'manual':
      return <ManualAdd />
    case 'settings':
      return <Settings />
    case 'summary':
      return <Summary />
    case 'import':
      return <Import />
    case 'review':
      return <Review />
    case 'notFound':
      return <Library />
  }
}

export function App() {
  const route = useRoute()
  const settings = useSettings()
  const [update, setUpdate] = useState(false)

  // La apariencia guardada en IndexedDB manda (puede venir de una copia importada).
  useEffect(() => applyAppearance(settings.theme, settings.accent), [settings.theme, settings.accent])

  useEffect(() => {
    document.title = TITLES[route.name] ? `${TITLES[route.name]} · Incipit` : 'Incipit'
  }, [route.name])

  useEffect(() => {
    // La importación sigue donde se quedó si se cerró la app a medias.
    void resumeMatching()
    window.addEventListener('online', () => void resumeMatching())
    // Que el navegador no borre los datos para liberar espacio.
    void navigator.storage?.persist?.()
    const onUpdate = () => setUpdate(true)
    window.addEventListener(UPDATE_EVENT, onUpdate)
    return () => window.removeEventListener(UPDATE_EVENT, onUpdate)
  }, [])

  return (
    <ToastProvider>
      <a className="skip-link" href="#main">
        Saltar al contenido
      </a>
      {update && (
        <div className="update-banner" role="status">
          <span>{t.update.ready}</span>
          <button type="button" onClick={applyUpdate}>
            {t.update.reload}
          </button>
        </div>
      )}
      <div id="main" className="main">
        <Suspense fallback={<main className="screen" aria-busy="true" />}>
          <Screen route={route} />
        </Suspense>
      </div>
      <TabBar current={route} />
    </ToastProvider>
  )
}
