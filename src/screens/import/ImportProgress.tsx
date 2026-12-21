import { useImportStats } from '../../import/stats'
import { t } from '../../strings'
import { Link } from '../../ui/TabBar'

/** Aviso discreto mientras la importación busca los libros en el catálogo. */
export function ImportProgress() {
  const s = useImportStats()
  if (!s?.pending) return null
  const done = s.total - s.pending
  const pct = s.total ? Math.round((done / s.total) * 100) : 0
  return (
    <Link to={{ name: 'import' }} className="import-progress">
      <span className="caps num">{t.library.importing(done, s.total)}</span>
      <span className="import-progress-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Progreso de la importación">
        <i style={{ width: `${pct}%` }} />
      </span>
    </Link>
  )
}
