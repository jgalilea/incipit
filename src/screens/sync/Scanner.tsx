import { codeFromQr } from '../../sync/actions'
import { syncText } from '../../syncStrings'
import { CameraScanner, frame, type Detect } from '../../ui/CameraScanner'

/** `BarcodeDetector` si el navegador lo tiene (Android) y, si no, `jsQR`, que se carga solo aquí. */
async function createQrDetector(): Promise<Detect> {
  const formats = window.BarcodeDetector ? await window.BarcodeDetector.getSupportedFormats?.() : undefined
  if (window.BarcodeDetector && (!formats || formats.includes('qr_code'))) {
    const detector = new window.BarcodeDetector({ formats: ['qr_code'] })
    return async (el) => (await detector.detect(el))[0]?.rawValue ?? null
  }
  const { default: jsQR } = await import('jsqr')
  const canvas = document.createElement('canvas')
  return async (el) => {
    // Basta con una imagen pequeña: el QR ocupa buena parte del visor.
    const img = frame(el, canvas, 640)
    return img ? (jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null) : null
  }
}

/** Lector de QR dentro de la app (decidido con el usuario: en iPhone, el enlace del QR abriría Safari y no la app instalada). */
export function Scanner({ onCode, onCancel }: { onCode: (code: string) => void; onCancel: () => void }) {
  return (
    <CameraScanner
      title={syncText.scan}
      cameraLabel={syncText.camera}
      aim={syncText.scanAim}
      noCamera={syncText.scanNoCamera}
      createDetector={createQrDetector}
      onText={(text) => {
        const code = codeFromQr(text)
        if (!code) return { accept: false, message: syncText.scanNotQr }
        onCode(code)
        return { accept: true, message: syncText.scanFound }
      }}
      onCancel={onCancel}
    />
  )
}
