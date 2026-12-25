/**
 * Traducir una sinopsis al español (fase 4): primero el traductor del navegador (`Translator`, en el
 * propio dispositivo) y, si no lo hay o falla, el servidor de Incipit (worker/translate.ts), que solo
 * recibe el id de la obra.
 */
const TARGET = 'es'

export const TRANSLATE_URL = '/api/translate'
const TIMEOUT = 45_000

export type TranslateFailure = 'aiLimit' | 'tooMany' | 'offline' | 'failed'

export class TranslationError extends Error {
  constructor(readonly reason: TranslateFailure) {
    super(reason)
  }
}

export interface Translated {
  text: string
  /** Solo el principio (era muy larga). */
  partial?: boolean
}

interface BrowserTranslator {
  translate(text: string): Promise<string>
  destroy(): void
}

interface TranslatorFactory {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<'unavailable' | 'downloadable' | 'downloading' | 'available'>
  create(o: {
    sourceLanguage: string
    targetLanguage: string
    signal?: AbortSignal
    monitor?: (m: EventTarget) => void
  }): Promise<BrowserTranslator>
}

export interface TranslateOptions {
  signal?: AbortSignal
  /** Descarga del modelo del navegador, de 0 a 1. */
  onDownload?: (loaded: number) => void
}

/** Traduce párrafo a párrafo, con los saltos como estaban (y las definiciones de enlaces sin tocar). */
export async function byParagraph(text: string, translate: (p: string) => Promise<string>): Promise<string> {
  const out: string[] = []
  for (const part of text.split(/(\n+)/)) {
    if (!part.trim() || /^\s*\[[^\]]+\]:\s*\S+/.test(part)) out.push(part)
    else {
      const done = await translate(part)
      if (!done.trim()) throw new Error('El navegador no ha traducido nada')
      out.push(done)
    }
  }
  return out.join('')
}

/** Con el traductor del navegador; null si no lo hay para ese idioma o falla. */
async function inBrowser(text: string, language: string, opts: TranslateOptions): Promise<string | null> {
  const factory = (globalThis as { Translator?: TranslatorFactory }).Translator
  if (!factory) return null
  const pair = { sourceLanguage: language, targetLanguage: TARGET }
  try {
    if ((await factory.availability(pair)) === 'unavailable') return null
    // Sin esperas antes: descargar el modelo exige el toque del usuario, que caduca enseguida.
    const translator = await factory.create({
      ...pair,
      signal: opts.signal,
      monitor: (m) => m.addEventListener('downloadprogress', (e) => opts.onDownload?.((e as Event & { loaded: number }).loaded)),
    })
    try {
      return await byParagraph(text, (p) => translator.translate(p))
    } finally {
      translator.destroy()
    }
  } catch {
    if (opts.signal?.aborted) throw new TranslationError('failed')
    return null
  }
}

async function onServer(workId: string, opts: TranslateOptions): Promise<Translated> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new TranslationError('offline')
  const timeout = AbortSignal.timeout(TIMEOUT)
  let res: Response
  try {
    res = await fetch(TRANSLATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ workId }),
      signal: opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout,
    })
  } catch {
    // Con conexión, es que ha tardado demasiado o se ha cortado.
    throw new TranslationError(timeout.aborted ? 'failed' : 'offline')
  }
  const body = (await res.json().catch(() => null)) as { translation?: unknown; partial?: unknown; error?: string } | null
  if (!res.ok) throw new TranslationError(body?.error === 'aiLimit' || body?.error === 'tooMany' ? body.error : 'failed')
  if (typeof body?.translation !== 'string' || !body.translation.trim()) throw new TranslationError('failed')
  return { text: body.translation, ...(body.partial === true ? { partial: true } : {}) }
}

/** `original`: la sinopsis ya limpia; `language`: su idioma, si se sabe (si no, solo el servidor). */
export async function translateSynopsis(
  workId: string,
  original: string,
  language: string | undefined,
  opts: TranslateOptions = {},
): Promise<Translated> {
  const local = language ? await inBrowser(original, language, opts) : null
  return local ? { text: local } : onServer(workId, opts)
}
