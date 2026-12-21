import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { cleanDescription } from '../catalog/text'
import { Markdown, plainText } from './Markdown'

const html = (text: string) => renderToStaticMarkup(createElement(Markdown, { text }))

describe('Markdown de las sinopsis', () => {
  it('cursiva, negrita y párrafos', () => {
    expect(html('*Nada* es la primera novela de **Carmen Laforet**.\n\nGanó el Nadal.')).toBe(
      '<div class="markdown prose"><p><em>Nada</em> es la primera novela de <strong>Carmen Laforet</strong>.</p><p>Ganó el Nadal.</p></div>',
    )
  })

  it('no confunde guiones bajos dentro de palabras ni asteriscos sueltos', () => {
    expect(html('snake_case_name y 2 * 3 = 6')).toBe('<div class="markdown prose"><p>snake_case_name y 2 * 3 = 6</p></div>')
  })

  it('enlaces en línea y de referencia, solo http(s), en pestaña nueva', () => {
    const out = html('Ver [la web](https://example.org) y [fuente][1].\n\n[1]: https://openlibrary.org/x')
    expect(out).toContain('<a href="https://example.org" target="_blank" rel="noopener noreferrer nofollow">la web</a>')
    expect(out).toContain('<a href="https://openlibrary.org/x" target="_blank" rel="noopener noreferrer nofollow">fuente</a>')
    expect(out).not.toContain('[1]:')
  })

  it('no permite enlaces javascript ni HTML incrustado', () => {
    const out = html('[clic](javascript:alert(1)) <img src=x onerror=alert(1)>')
    expect(out).not.toContain('href')
    expect(out).not.toContain('<img')
    expect(out).toContain('&lt;img')
  })

  it('listas y saltos de línea', () => {
    expect(html('Incluye:\n- Uno\n- Dos\n\nFin')).toBe(
      '<div class="markdown prose"><p>Incluye:</p><ul><li>Uno</li><li>Dos</li></ul><p>Fin</p></div>',
    )
    expect(html('Línea uno\nLínea dos')).toBe('<div class="markdown prose"><p>Línea uno<br/>Línea dos</p></div>')
  })

  it('quita las notas de origen de Open Library', () => {
    expect(cleanDescription('Texto bueno. ([source][1])\n\n[1]: http://x')).toBe('Texto bueno.\n\n[1]: http://x')
    expect(cleanDescription('Texto bueno.\n\n----------\nContains:\n- [A](https://openlibrary.org/works/OL1W)')).toBe('Texto bueno.')
  })

  it('texto plano para medir la longitud', () => {
    expect(plainText('*Nada* es [un libro](https://x.org) **bueno**.\n\n[1]: https://y')).toBe('Nada es un libro bueno.')
  })
})
