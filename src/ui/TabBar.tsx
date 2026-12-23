import { href, navigate, type Route } from '../router'
import { t } from '../strings'

const TABS = [
  { route: { name: 'library' }, label: t.tabs.library, match: ['library', 'shelf', 'book', 'settings', 'sync', 'privacy', 'import', 'review', 'manual'] },
  { route: { name: 'search' }, label: t.tabs.search, match: ['search'] },
  { route: { name: 'summary' }, label: t.tabs.summary, match: ['summary'] },
] as const satisfies readonly { route: Route; label: string; match: readonly Route['name'][] }[]

export function TabBar({ current }: { current: Route }) {
  return (
    <nav className="tabbar caps" aria-label="Secciones">
      {TABS.map((tab) => {
        const active = (tab.match as readonly string[]).includes(current.name)
        return (
          <a
            key={tab.label}
            href={href(tab.route)}
            aria-current={active ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault()
              navigate(tab.route)
            }}
          >
            {tab.label}
          </a>
        )
      })}
    </nav>
  )
}

/** Enlace interno que navega sin recargar. */
export function Link({
  to,
  children,
  className,
  ...rest
}: { to: Route; children: React.ReactNode; className?: string } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'href'>) {
  return (
    <a
      {...rest}
      className={className}
      href={href(to)}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
        e.preventDefault()
        // Si el enlace lleva una portada dentro, esa es la que vuela a la ficha.
        navigate(to, { cover: e.currentTarget.querySelector<HTMLElement>('[data-cover-book]') })
      }}
    >
      {children}
    </a>
  )
}
