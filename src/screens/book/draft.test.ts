import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadDraft, prepareDraft, saveDraft } from './draft'

beforeEach(() => {
  const store = new Map<string, string>()
  vi.stubGlobal('sessionStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  })
})

const ISBN = '9788400000011'

describe('borrador del alta a mano', () => {
  it('sin título pero con algo escrito, se respeta al volver a escanear', () => {
    prepareDraft(ISBN, {}, 'manual')
    saveDraft(ISBN, { ...loadDraft(ISBN)!, values: { isbn: ISBN, title: '', authors: 'Carmen Laforet' } })
    prepareDraft(ISBN, {}, 'manual')
    expect(loadDraft(ISBN)!.values.authors).toBe('Carmen Laforet')
  })

  it('también si lo que se hizo fue borrar un dato que venía puesto', () => {
    prepareDraft(ISBN, { authors: 'Inés Vidal' }, 'bne')
    saveDraft(ISBN, { ...loadDraft(ISBN)!, values: { isbn: ISBN, authors: '' } })
    prepareDraft(ISBN, { authors: 'Inés Vidal' }, 'bne')
    expect(loadDraft(ISBN)!.values.authors).toBe('')
  })

  it('sin tocar nada, se rellena con lo que se sabe ahora', () => {
    prepareDraft(ISBN, {}, 'manual')
    prepareDraft(ISBN, { title: 'La casa vacía' }, 'bne')
    expect(loadDraft(ISBN)).toMatchObject({ values: { title: 'La casa vacía' }, source: 'bne' })
  })
})
