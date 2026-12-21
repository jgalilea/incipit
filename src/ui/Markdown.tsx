/**
 * Markdown sencillo para las sinopsis de Open Library, que lo usan a menudo
 * («*Nada* es la primera novela…»). Se convierte directamente en elementos
 * de React, sin HTML: no hay forma de inyectar código.
 *
 * Admite párrafos, saltos de línea, listas (- * 1.), títulos (#), cursiva,
 * negrita, enlaces en línea y enlaces de referencia ([texto][1] con
 * «[1]: https://…» al final), y separadores (---).
 */
import { Fragment, type ReactNode } from 'react'

type Refs = Map<string, string>

const safeUrl = (url: string): string | null => {
  const u = url.trim().replace(/^<|>$/g, '')
  return /^https?:\/\//i.test(u) ? u : null
}

/** Texto de una línea con énfasis y enlaces. */
export function inline(text: string, refs: Refs, key = 'i'): ReactNode[] {
  const out: ReactNode[] = []
  // Enlaces, negrita (** o __), cursiva (* o _). El orden importa: ** antes que *.
  const re = /\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|\[([^\]]+)\]\[([^\]]*)\]|\*\*(.+?)\*\*|__(.+?)__|\*(?!\s)(.+?)\*|(?<![\w])_(?!\s)(.+?)_(?![\w])/g
  let last = 0
  let n = 0
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const k = `${key}-${n++}`
    if (m[1] !== undefined || m[3] !== undefined) {
      const label = m[1] ?? m[3]!
      const url = safeUrl(m[2] ?? refs.get((m[4] || m[3]!).toLowerCase()) ?? '')
      out.push(
        url ? (
          <a key={k} href={url} target="_blank" rel="noopener noreferrer nofollow">
            {inline(label, refs, k)}
          </a>
        ) : (
          <Fragment key={k}>{inline(label, refs, k)}</Fragment>
        ),
      )
    } else if (m[5] !== undefined || m[6] !== undefined) {
      out.push(<strong key={k}>{inline(m[5] ?? m[6]!, refs, k)}</strong>)
    } else {
      out.push(<em key={k}>{inline(m[7] ?? m[8]!, refs, k)}</em>)
    }
    last = m.index + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

/** Separa las definiciones de enlaces de referencia del resto del texto. */
function extractRefs(lines: string[]): { lines: string[]; refs: Refs } {
  const refs: Refs = new Map()
  const rest = lines.filter((l) => {
    const m = l.match(/^\s*\[([^\]]+)\]:\s*(\S+)/)
    if (m) refs.set(m[1]!.toLowerCase(), m[2]!)
    return !m
  })
  return { lines: rest, refs }
}

export function Markdown({ text, className = 'prose' }: { text: string; className?: string }) {
  const { lines, refs } = extractRefs(text.replace(/\r/g, '').split('\n'))
  const blocks: ReactNode[] = []
  let para: string[] = []
  let list: { ordered: boolean; items: string[] } | null = null

  const flushPara = () => {
    if (para.length) {
      const k = `p${blocks.length}`
      blocks.push(
        <p key={k}>
          {para.flatMap((l, i) => (i ? [<br key={`${k}-br${i}`} />, ...inline(l, refs, `${k}-${i}`)] : inline(l, refs, `${k}-${i}`)))}
        </p>,
      )
    }
    para = []
  }
  const flushList = () => {
    if (list) {
      const k = `l${blocks.length}`
      const items = list.items.map((it, i) => <li key={i}>{inline(it, refs, `${k}-${i}`)}</li>)
      blocks.push(list.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>)
    }
    list = null
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    const bullet = line.match(/^\s*(?:[-*+]|(\d+)[.)])\s+(.*)$/)
    if (!line.trim()) {
      flushPara()
      flushList()
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara()
      flushList()
      blocks.push(<hr key={`hr${blocks.length}`} />)
    } else if (/^#{1,6}\s/.test(line)) {
      flushPara()
      flushList()
      blocks.push(
        <p key={`h${blocks.length}`} className="md-heading">
          {inline(line.replace(/^#+\s*/, ''), refs, `h${blocks.length}`)}
        </p>,
      )
    } else if (bullet) {
      flushPara()
      const ordered = bullet[1] !== undefined
      if (!list || list.ordered !== ordered) {
        flushList()
        list = { ordered, items: [] }
      }
      list.items.push(bullet[2]!)
    } else if (list && /^\s{2,}/.test(raw)) {
      // Continuación de un elemento de la lista.
      list.items[list.items.length - 1] += ` ${line.trim()}`
    } else {
      flushList()
      para.push(line.trim())
    }
  }
  flushPara()
  flushList()
  return <div className={`markdown ${className}`}>{blocks}</div>
}

/** El texto sin marcas, para recortar la vista previa sin cortar a medias un enlace. */
export function plainText(text: string): string {
  const { lines, refs } = extractRefs(text.replace(/\r/g, '').split('\n'))
  void refs
  return lines
    .join('\n')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w])[*_](?!\s)(.+?)[*_](?![\w])/g, '$1$2')
    .replace(/^#+\s*/gm, '')
    .trim()
}
