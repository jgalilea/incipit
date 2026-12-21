import type { ReactNode } from 'react'

/** Sección numerada con filete: «01  LEYENDO AHORA ……… 196». */
export function Section({
  n,
  title,
  aside,
  as: Tag = 'h2',
  id,
}: {
  n: number
  title: string
  aside?: ReactNode
  as?: 'h2' | 'h3'
  id?: string
}) {
  return (
    <Tag className="section caps" id={id}>
      <span className="section-n num" aria-hidden="true">
        {String(n).padStart(2, '0')}
      </span>
      <span>{title}</span>
      {aside !== undefined && <em className="num">{aside}</em>}
    </Tag>
  )
}
