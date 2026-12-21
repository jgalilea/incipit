import { useState } from 'react'
import { cleanDescription } from '../catalog/text'
import { Markdown, plainText } from './Markdown'

/**
 * Sinopsis con su formato (Markdown). Si es larga, se muestran unas líneas
 * con un fundido y «Ver más»: se recorta a la vista, no el texto, para no
 * partir un enlace o una cursiva por la mitad.
 */
export function Description({ text, threshold = 600 }: { text: string; threshold?: number }) {
  const [open, setOpen] = useState(false)
  const clean = cleanDescription(text)
  const long = plainText(clean).length > threshold
  return (
    <>
      <div className={long && !open ? 'description clamped' : 'description'}>
        <Markdown text={clean} />
      </div>
      {long && (
        <button type="button" className="link-accent caps" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Ver menos' : 'Ver más'}
        </button>
      )}
    </>
  )
}
