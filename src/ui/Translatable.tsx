/**
 * La sinopsis de Open Library con «Traducir» si no está en español, «Ver el original» y la etiqueta
 * de traducción automática. La traducción se guarda con la obra (en este dispositivo) para no volver
 * a pedirla; si la sinopsis cambia, se descarta.
 */
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { detectLanguage } from '../catalog/detectLanguage'
import { translateSynopsis, TranslationError, type Translated, type TranslateFailure } from '../catalog/translate'
import { translationSource } from '../catalog/translationSource'
import { db } from '../db/db'
import type { Work } from '../lib/model'
import { t } from '../strings'
import { translateText } from '../translateStrings'
import { Description } from './Description'

export function Translatable({
  workId,
  text,
  threshold,
  source = true,
  work,
}: {
  workId: string
  /** La descripción de Open Library, tal cual. */
  text: string
  threshold?: number
  /** Poner «Fuente: Open Library» debajo (en la ficha previa del original no se pone). */
  source?: boolean
  /** Para guardar la traducción si la obra aún no está guardada. */
  work?: () => Work
}) {
  const original = useMemo(() => translationSource(text), [text])
  const language = useMemo(() => detectLanguage(original), [original])
  const stored = useLiveQuery(async () => (await db.works.get(workId))?.translation, [workId])
  const [fresh, setFresh] = useState<(Translated & { of: string }) | null>(null)
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState<number | boolean>(false)
  const [failure, setFailure] = useState<TranslateFailure | null>(null)
  const abort = useRef<AbortController>(undefined)
  useEffect(() => () => abort.current?.abort(), [workId])

  const saved = fresh?.of === original ? fresh : stored?.of === original ? stored : undefined
  const translated = shown ? saved : undefined

  const translate = async () => {
    setFailure(null)
    if (saved) return setShown(true)
    const ctrl = new AbortController()
    abort.current = ctrl
    setBusy(true)
    try {
      const result = await translateSynopsis(workId, original, language, { signal: ctrl.signal, onDownload: (p) => p < 1 && setBusy(p) })
      if (ctrl.signal.aborted) return
      const translation = { of: original, ...result }
      setFresh(translation)
      setShown(true)
      if (!(await db.works.update(workId, { translation })) && work) await db.works.put({ ...work(), translation })
    } catch (e) {
      if (!ctrl.signal.aborted) setFailure(e instanceof TranslationError ? e.reason : 'failed')
    } finally {
      setBusy(false)
    }
  }

  const label = [
    translated && translateText.label,
    translated?.partial && translateText.partial,
    (translated || source) && t.book.source('Open Library'),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      {translated ? (
        <div lang="es" key="es">
          <Description text={translated.text} threshold={threshold} />
        </div>
      ) : (
        <div lang={language ?? ''} key="original">
          <Description text={text} threshold={threshold} />
        </div>
      )}
      {label && <p className="source caps">{label}</p>}
      {language !== 'es' && original && (
        <div className="translate" aria-live="polite">
          {failure && <p className="error">{translateText.errors[failure]}</p>}
          {typeof busy === 'number' ? (
            <p className="note">{translateText.downloading(busy)}</p>
          ) : null}
          <button type="button" className="link-accent caps" disabled={busy !== false} onClick={() => (translated ? setShown(false) : void translate())}>
            {translated ? translateText.original : busy !== false ? translateText.translating : failure ? translateText.retry : translateText.translate}
          </button>
        </div>
      )}
    </>
  )
}
