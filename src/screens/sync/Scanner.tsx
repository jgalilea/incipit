import { useEffect, useRef, useState } from 'react'
import { codeFromQr } from '../../sync/actions'
import { t } from '../../strings'

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts: { formats: string[] }) => Detector
  }
}

/**
 * Lector de QR dentro de la app (decidido con el usuario: en iPhone, el enlace
 * del QR abriría Safari y no la app instalada). Usa `BarcodeDetector` si el
 * navegador lo tiene (Android) y, si no, `jsQR`, que se carga solo aquí.
 */
export function Scanner({ onCode, onCancel }: { onCode: (code: string) => void; onCancel: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [message, setMessage] = useState<string>(t.sync.scanAim)
  const [found, setFound] = useState(false)
  const done = useRef(false)

  useEffect(() => {
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const canvas = document.createElement('canvas')

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      } catch {
        setMessage(t.sync.scanNoCamera)
        return
      }
      if (stopped) return stream.getTracks().forEach((tr) => tr.stop())
      const v = video.current!
      v.srcObject = stream
      await v.play().catch(() => undefined)
      let detect: (v: HTMLVideoElement) => Promise<string | null>
      const formats = window.BarcodeDetector ? await (window.BarcodeDetector as unknown as { getSupportedFormats?: () => Promise<string[]> }).getSupportedFormats?.() : undefined
      if (window.BarcodeDetector && (!formats || formats.includes('qr_code'))) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
        detect = async (el) => (await detector.detect(el))[0]?.rawValue ?? null
      } else {
        const { default: jsQR } = await import('jsqr')
        detect = async (el) => {
          const w = el.videoWidth
          const h = el.videoHeight
          if (!w || !h) return null
          // Basta con una imagen pequeña: el QR ocupa buena parte del visor.
          const scale = Math.min(1, 640 / Math.max(w, h))
          canvas.width = Math.round(w * scale)
          canvas.height = Math.round(h * scale)
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!
          ctx.drawImage(el, 0, 0, canvas.width, canvas.height)
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
          return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null
        }
      }
      const tick = async () => {
        if (stopped || done.current) return
        try {
          const text = await detect(v)
          if (text) {
            const code = codeFromQr(text)
            if (code) {
              done.current = true
              setFound(true)
              setMessage(t.sync.scanFound)
              onCode(code)
              return
            }
            setMessage(t.sync.scanNotQr)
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
  }, [onCode])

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
    <div className="scanner" role="dialog" aria-modal="true" aria-label={t.sync.scan}>
      <div className="scanner-view">
        <video ref={video} muted playsInline aria-label={t.sync.camera} />
        <div className={`scanner-frame${found ? ' found' : ''}`} aria-hidden="true" />
      </div>
      <div className="scanner-foot">
        <p role="status">{message}</p>
        <button type="button" className="btn" onClick={onCancel} ref={cancel}>
          {t.cancel}
        </button>
      </div>
    </div>
  )
}
