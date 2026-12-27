import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { applyPending } from './db/journal'
import { LibraryProvider, useBooks, useSettings } from './db/hooks'
import { coverPriority, prefetchCovers } from './catalog/prefetch'
import { applyAppearance } from './lib/appearance'
import { applyUpdate, UPDATE_EVENT } from './pwa'
import { useRoute, type Route } from './router'
import { Library } from './screens/library/Library'
import { db } from './db/db'
import { needsEnrichment } from './catalog/enrichState'
import { setReceivedListener } from './sync/state'
import { t } from './strings'
import { TabBar } from './ui/TabBar'
import { ToastProvider } from './ui/Toast'

// Al arrancar solo hace falta la Biblioteca: el resto se carga aparte (y el
// service worker lo tiene precargado, así que sin conexión también va).
/**
 * Pantalla cargada aparte. Al precargarla se guarda el componente y desde
 * entonces se pinta directamente: `lazy` siempre suspende la primera vez,
 * aunque el código ya esté descargado, y React 19 retiene unos cientos de
 * milisegundos la pantalla de espera.
 */
function screen<P extends object>(load: () => Promise<ComponentType<P>>) {
  let Loaded: ComponentType<P> | null = null
  const preload = (): Promise<{ default: ComponentType<P> }> =>
    load().then((C) => {
      Loaded = C
      return { default: C }
    })
  const Lazy = lazy<ComponentType<P>>(preload)
  const Component = (props: P) => (Loaded ? <Loaded {...props} /> : <Lazy {...props} />)
  return Object.assign(Component, { preload })
}

const BookDetail = screen(() => import('./screens/book/BookDetail').then((m) => m.BookDetail))
const Shelf = screen(() => import('./screens/shelf/Shelf').then((m) => m.Shelf))
const Search = screen(() => import('./screens/search/Search').then((m) => m.Search))
const Settings = screen(() => import('./screens/settings/Settings').then((m) => m.Settings))
const Summary = screen(() => import('./screens/summary/Summary').then((m) => m.Summary))
const Import = screen(() => import('./screens/import/Import').then((m) => m.Import))
const Review = screen(() => import('./screens/import/Review').then((m) => m.Review))
const ManualAdd = screen(() => import('./screens/book/ManualAdd').then((m) => m.ManualAdd))
const Sync = screen(() => import('./screens/sync/Sync').then((m) => m.Sync))
const Privacy = screen(() => import('./screens/privacy/Privacy').then((m) => m.Privacy))

/**
 * En cuanto la app está quieta se carga el resto de pantallas: el arranque
 * sigue siendo ligero y, al tocar, la pantalla ya está lista.
 */
function preloadScreens() {
  const all = [BookDetail, Shelf, Search, Summary, Settings, ManualAdd, Import, Review, Sync, Privacy]
  const run = () => {
    all.forEach((s) => void s.preload().catch(() => undefined))
    // Respuestas del catálogo guardadas hace más de 30 días: fuera (la caché no paraba de crecer).
    void import('./catalog/openLibrary').then((m) => m.trimHttpCache()).catch(() => undefined)
  }
  if ('requestIdleCallback' in window) requestIdleCallback(run, { timeout: 2000 })
  else setTimeout(run, 1000)
}

/** Arranca la cola de emparejamiento solo si hay algo pendiente (así no se carga el catálogo sin necesidad). */
async function resumeMatching() {
  if (await db.books.where('match.state').equals('pending').count()) {
    const { startMatchQueue } = await import('./import/queue')
    void startMatchQueue()
  } else await resumeEnrichment()
}

/** «También los que tengo» (cambio de país) a medias: se sigue. */
async function resumeCountry() {
  if (await db.meta.get('countryJob')) {
    const { resumeCountryJob } = await import('./import/recountry')
    void resumeCountryJob()
  }
}

/** Libros sin completar con Wikidata y la BNE (los que ya había, si falló la red o si hay que repasarlos). */
async function resumeEnrichment() {
  if ((await db.books.where('deleted').equals(0).filter(needsEnrichment).count()) > 0) {
    const { startEnrichment } = await import('./catalog/enrichQueue')
    void startEnrichment()
  }
}

/**
 * Libros que llegan de otro dispositivo sin completar (allí falló, o se sincronizaron antes de
 * terminar): se completan aquí, pero al cabo de un minuto, porque lo normal es que el otro
 * lo termine y llegue en la siguiente sincronización (pasó el 23-12-2026: añadido en el
 * ordenador sin saga, el móvil tampoco la tenía hasta reiniciar la app).
 */
let enrichLater: ReturnType<typeof setTimeout> | undefined
setReceivedListener(() => {
  clearTimeout(enrichLater)
  enrichLater = setTimeout(() => void resumeEnrichment().catch(() => undefined), 60_000)
})

const TITLES: Partial<Record<Route['name'], string>> = {
  search: 'Buscar',
  settings: 'Ajustes',
  summary: 'Resumen',
  import: 'Importar de Goodreads',
  review: 'Revisar la importación',
  manual: 'Añadir a mano',
  sync: 'Sincronizar dispositivos',
  privacy: 'Privacidad',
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
      return <Search key={route.q ?? ''} initial={route.q} initialTheme={route.theme} />
    case 'manual':
      return <ManualAdd key={route.isbn ?? ''} isbn={route.isbn} />
    case 'settings':
      return <Settings />
    case 'sync':
      return <Sync link={route.link} />
    case 'privacy':
      return <Privacy />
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
  return (
    <LibraryProvider>
      <Shell />
    </LibraryProvider>
  )
}

function Shell() {
  const route = useRoute()
  const settings = useSettings()
  const books = useBooks()
  const [update, setUpdate] = useState(false)

  // Portadas por adelantado, cuando la app está quieta (y cada vez que llegan libros nuevos).
  useEffect(() => {
    if (!books?.length) return
    const run = () => void prefetchCovers(coverPriority(books))
    // requestIdleCallback no existe en Safari: allí, un temporizador.
    const idle = typeof requestIdleCallback === 'function'
    const id = idle ? requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1500)
    return () => (idle ? cancelIdleCallback(id as number) : clearTimeout(id))
  }, [books])

  // Que el navegador no borre los datos para liberar espacio. Solo cuando ya hay libros: Firefox lo
  // pregunta con un aviso, y en la primera visita no hay nada que proteger.
  const hasBooks = !!books?.length
  useEffect(() => {
    if (hasBooks) void navigator.storage?.persist?.().catch(() => undefined)
  }, [hasBooks])

  // La apariencia guardada en IndexedDB manda (puede venir de una copia importada).
  useEffect(() => applyAppearance(settings.theme, settings.accent), [settings.theme, settings.accent])

  useEffect(() => {
    document.title = TITLES[route.name] ? `${TITLES[route.name]} · Incipit` : 'Incipit'
  }, [route.name])

  useEffect(() => {
    // Lo que quedó a medio guardar al cerrarse la app (notas, progreso), y la importación donde se quedó.
    void applyPending().catch(() => undefined)
    void resumeMatching()
    void resumeCountry()
    // Sincronización en segundo plano (solo hace peticiones si este dispositivo está vinculado).
    // El motor se carga aparte: no hace falta para pintar la Biblioteca.
    void import('./sync/engine').then((m) => m.initSync()).catch(() => undefined)
    preloadScreens()
    const onOnline = () => {
      void resumeMatching()
      void resumeCountry()
    }
    window.addEventListener('online', onOnline)
    const onUpdate = () => setUpdate(true)
    window.addEventListener(UPDATE_EVENT, onUpdate)
    return () => {
      window.removeEventListener(UPDATE_EVENT, onUpdate)
      window.removeEventListener('online', onOnline)
    }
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
        {/* Si una pantalla falla, se explica y se ofrece salir (en vez de quedarse en blanco). */}
        <ErrorBoundary resetKey={`${route.name}:${'id' in route ? route.id : ''}`}>
          <Suspense fallback={<main className="screen" aria-busy="true" />}>
            <Screen route={route} />
          </Suspense>
        </ErrorBoundary>
      </div>
      <TabBar current={route} />
    </ToastProvider>
  )
}
