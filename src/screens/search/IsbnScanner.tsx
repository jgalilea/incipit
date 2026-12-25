import { useRef, useState } from 'react'
import { createIsbnDetector } from '../../catalog/barcode'
import { isBookEan, parseIsbn } from '../../catalog/isbn'
import { scanText } from '../../searchStrings'
import { CameraScanner } from '../../ui/CameraScanner'

/**
 * El lector del código de barras de un libro. Para darlo por bueno hacen falta dos lecturas iguales
 * seguidas. Sin cámara (o sin permiso) se puede escribir el ISBN.
 */
export function IsbnScanner({ onIsbn, onCancel }: { onIsbn: (isbn: string) => void; onCancel: () => void }) {
  const last = useRef('')
  const [typed, setTyped] = useState('')
  const [bad, setBad] = useState(false)
  return (
    <CameraScanner
      title={scanText.title}
      cameraLabel={scanText.camera}
      aim={scanText.aim}
      noCamera={scanText.noCamera}
      createDetector={createIsbnDetector}
      // Las barras de un EAN-13 son finas: con los 640 × 480 por defecto se leen mal.
      resolution={{ width: { ideal: 1280 }, height: { ideal: 720 } }}
      onText={(code) => {
        if (!isBookEan(code)) {
          last.current = ''
          return { accept: false, message: scanText.notBook }
        }
        if (code !== last.current) {
          last.current = code
          return { accept: false }
        }
        onIsbn(code)
        return { accept: true, message: scanText.found(code) }
      }}
      onCancel={onCancel}
    >
      {(noCamera) =>
        noCamera && (
          <form
            className="scanner-type"
            onSubmit={(e) => {
              e.preventDefault()
              const isbn = parseIsbn(typed)
              if (isbn) onIsbn(isbn)
              else setBad(true)
            }}
          >
            <input
              value={typed}
              onChange={(e) => (setTyped(e.target.value), setBad(false))}
              aria-label={scanText.type}
              placeholder={scanText.type}
              inputMode="numeric"
              enterKeyHint="search"
            />
            <button type="submit" className="btn">
              {scanText.typeGo}
            </button>
            {bad && <p role="alert">{scanText.typeBad}</p>}
          </form>
        )
      }
    </CameraScanner>
  )
}
