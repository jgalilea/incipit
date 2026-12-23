import { useSyncExternalStore } from 'react'
import { getEnrichPending, subscribeEnrichPending } from '../../catalog/enrichProgress'
import { useImportStats } from '../../import/stats'
import { t } from '../../strings'
import { Link } from '../../ui/TabBar'

/** Desde cuántos libros por completar se avisa (unos pocos se completan enseguida). */
const ENRICH_NOTICE = 5

/**
 * Aviso discreto mientras la importación busca los libros en el catálogo y,
 * después, mientras la cola los completa con Wikidata (despacio a propósito).
 */
export function ImportProgress() {
  const s = useImportStats()
  const enriching = useSyncExternalStore(subscribeEnrichPending, getEnrichPending)
  if (!s?.pending)
    return enriching >= ENRICH_NOTICE ? (
      // Sin role="status": el número cambia cada pocos segundos y el lector de pantalla lo repetiría sin parar.
      <p className="import-progress caps num">{t.library.enriching(enriching)}</p>
    ) : null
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
