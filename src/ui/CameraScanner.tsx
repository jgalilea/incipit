/**
 * La cámara dentro de la app, como un diálogo: abrirla, leer fotograma a fotograma, el foco y Escape,
 * y apagarla al salir. Qué se lee y qué se hace con ello lo pone quien la usa (el QR de
 * sincronizar, el código de barras de un libro).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../strings'

export interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>
}

declare global {
  interface Window {
    BarcodeDetector?: (new (opts: { formats: string[] }) => Detector) & { getSupportedFormats?: () => Promise<string[]> }
  }
}

/** Lo leído en el fotograma actual del vídeo, o null. */
export type Detect = (video: HTMLVideoElement) => Promise<string | null>

/** La imagen del vídeo, reducida a `max` puntos de lado, en el lienzo dado. */
export function frame(video: HTMLVideoElement, canvas: HTMLCanvasElement, max: number): ImageData | null {
  const w = video.videoWidth
  const h = video.videoHeight
  if (!w || !h) return null
  const scale = Math.min(1, max / Math.max(w, h))
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** Lo que se hace con algo leído: con `accept` se deja de leer; `message` sustituye al de abajo. */
export interface ScanAnswer {
  accept: boolean
  message?: string
}

export function CameraScanner({
  title,
  cameraLabel,
  aim,
  noCamera,
  createDetector,
  onText,
  onCancel,
  children,
  resolution,
}: {
  /** Lo que se le pide a la cámara además de ser la trasera (solo preferencias: nunca `exact`). */
  resolution?: MediaTrackConstraints
  title: string
  cameraLabel: string
  aim: string
  noCamera: string
  createDetector: () => Promise<Detect>
  onText: (text: string) => ScanAnswer
  onCancel: () => void
  /** Más en el pie; recibe si no hay cámara. */
  children?: (failed: boolean) => ReactNode
}) {
  const video = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState(aim)
  const [found, setFound] = useState(false)
  const [failed, setFailed] = useState(false)
  const done = useRef(false)
  // Las funciones más recientes, sin reiniciar la cámara cuando cambian.
  const read = useRef(onText)
  read.current = onText

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const fail = () => {
      setFailed(true)
      setMessage(noCamera)
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', ...resolution }, audio: false })
      } catch {
        fail()
        return
      }
      if (stopped) return stream.getTracks().forEach((tr) => tr.stop())
      const v = video.current!
      v.srcObject = stream
      await v.play().catch(() => undefined)
      let detect: Detect
      try {
        detect = await createDetector()
      } catch {
        fail()
        return
      }
      const tick = async () => {
        if (stopped || done.current) return
        try {
          const text = await detect(v)
          if (text && !stopped) {
            const answer = read.current(text)
            if (answer.message) setMessage(answer.message)
            if (answer.accept) {
              done.current = true
              setFound(true)
              return
            }
          }
        } catch {
          // Un fotograma que no se pudo leer: al siguiente.
        }
        timer = setTimeout(tick, 250)
      }
      void tick()
    }
    void start()
    return () => {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((tr) => tr.stop())
    }
    // Solo al abrir: la cámara no se reinicia mientras está abierto.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Un diálogo: el foco va dentro (al botón de cancelar) y Escape lo cierra; al cerrar, vuelve a donde estaba.
  const cancel = useRef<HTMLButtonElement>(null)
  const onCancelNow = useRef(onCancel)
  onCancelNow.current = onCancel
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    cancel.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancelNow.current()
    }
    addEventListener('keydown', onKey)
    return () => {
      removeEventListener('keydown', onKey)
      before?.focus()
    }
  }, [])

  return (
    <div className="scanner" role="dialog" aria-modal="true" aria-label={title}>
      <div className="scanner-view">
        <video ref={video} muted playsInline aria-label={cameraLabel} />
        <div className={`scanner-frame${found ? ' found' : ''}`} aria-hidden="true" />
      </div>
      <div className="scanner-foot">
        <p role="status">{message}</p>
        {children?.(failed)}
        <button type="button" className="btn" onClick={onCancel} ref={cancel}>
          {t.cancel}
        </button>
      </div>
    </div>
  )
}
