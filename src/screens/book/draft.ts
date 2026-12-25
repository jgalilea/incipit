/**
 * Borrador del alta a mano de un libro con ISBN (el que llega del escáner): lo que ya se había
 * escrito no se pierde al volver atrás, al buscar otra vez el mismo código ni al recargar.
 */
import type { Status } from '../../lib/model'
import type { FormValues } from './BookForm'

export interface Draft {
  values: Partial<FormValues>
  /** Con lo que se abrió el formulario: lo que no coincida lo ha escrito el usuario. */
  prefill?: Partial<FormValues>
  status?: Status
  /** De dónde salieron los datos, para decirlo. */
  source?: 'bne' | 'manual'
}

const key = (isbn: string) => `incipit.draft.${isbn}`

export function loadDraft(isbn: string): Draft | null {
  try {
    return JSON.parse(sessionStorage.getItem(key(isbn)) ?? 'null') as Draft | null
  } catch {
    return null
  }
}

export function saveDraft(isbn: string, draft: Draft): void {
  try {
    sessionStorage.setItem(key(isbn), JSON.stringify(draft))
  } catch {
    // Sin sessionStorage (modo privado): el borrador no sobrevive, el alta funciona igual.
  }
}

export function clearDraft(isbn: string): void {
  try {
    sessionStorage.removeItem(key(isbn))
  } catch {
    // Nada que quitar.
  }
}

const edited = ({ values, prefill }: Draft): boolean =>
  (Object.keys(values) as (keyof FormValues)[]).some((k) => (values[k] ?? '') !== (prefill?.[k] ?? (k === 'isbn' ? values.isbn : '')))

/** Antes de abrir el alta desde el escáner: si ya había algo escrito para ese ISBN, se respeta. */
export function prepareDraft(isbn: string, values: Partial<FormValues>, source: Draft['source']): void {
  const old = loadDraft(isbn)
  // Se respeta si tiene título o si algún dato se ha tocado (aunque siga sin título).
  if (old && (old.values.title || edited(old))) return
  const prefill = { ...values, isbn }
  saveDraft(isbn, { values: prefill, prefill, status: old?.status, source })
}
