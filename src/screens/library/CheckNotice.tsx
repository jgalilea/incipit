import { missingData, needsReview } from '../../import/stats'
import type { Book } from '../../lib/model'
import { t } from '../../strings'
import { Link } from '../../ui/TabBar'

/**
 * «Por revisar»: los dudosos de la importación y los que tienen datos
 * incompletos. Lleva a la pantalla Revisar. No sale si no hay nada.
 */
export function CheckNotice({ books }: { books: Book[] }) {
  const doubtful = books.filter(needsReview).length
  const incomplete = books.filter((b) => !needsReview(b) && missingData(b).length).length
  if (!doubtful && !incomplete) return null
  const parts = [doubtful ? t.check.doubtful(doubtful) : '', incomplete ? t.check.incomplete(incomplete) : ''].filter(Boolean)
  return (
    <Link to={{ name: 'review' }} className="check-notice">
      <b className="caps">{t.check.title}</b>
      <span>{parts.join(' · ')}</span>
      <span className="chev" aria-hidden="true">
        ›
      </span>
    </Link>
  )
}
