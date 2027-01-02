import { ScanBarcode } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useT } from '@/shared/i18n'
import { Button, Dialog, TextField } from '@/shared/ui'

/** Not every browser can read codes with the camera. Where it cannot, only typing is offered. */
interface Detector {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>
}
const detector = (window as unknown as { BarcodeDetector?: new () => Detector }).BarcodeDetector
const canUseCamera = () => Boolean(detector && navigator.mediaDevices?.getUserMedia)

const LOOK_MS = 300

/** A box for a hand scanner or typing, and a camera button where the browser allows it. */
export function BarcodeEntry({ onCode }: { onCode: (code: string) => void }) {
  const t = useT('stock')
  const [text, setText] = useState('')
  const [camera, setCamera] = useState(false)
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        if (text.trim()) onCode(text.trim())
        setText('')
      }}
    >
      <TextField
        className="flex-1"
        label={t('count.barcode')}
        hint={t('count.barcode_hint')}
        value={text}
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        enterKeyHint="search"
        onChange={(e) => setText(e.target.value)}
      />
      {canUseCamera() && (
        <Button
          type="button"
          size="lg"
          variant="secondary"
          icon={<ScanBarcode className="size-5" aria-hidden />}
          onClick={() => setCamera(true)}
        >
          {t('count.scan')}
        </Button>
      )}
      {camera && (
        <Camera
          onClose={() => setCamera(false)}
          onCode={(code) => {
            setCamera(false)
            onCode(code)
          }}
        />
      )}
    </form>
  )
}

function Camera({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const t = useT('stock')
  const video = useRef<HTMLVideoElement>(null)
  const [refused, setRefused] = useState(false)
  const found = useRef(onCode)
  found.current = onCode
  useEffect(() => {
    if (!detector) return
    const reader = new detector()
    let stream: MediaStream | null = null
    let timer = 0
    let gone = false
    const look = async () => {
      if (gone || !video.current) return
      // A frame that cannot be read is not a failure; the next one may.
      const [code] = await reader.detect(video.current).catch(() => [])
      if (gone) return
      if (code) found.current(code.rawValue)
      else timer = window.setTimeout(look, LOOK_MS)
    }
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then(async (opened) => {
        if (gone) {
          for (const track of opened.getTracks()) track.stop()
          return
        }
        stream = opened
        if (video.current) {
          video.current.srcObject = opened
          await video.current.play()
        }
        await look()
      })
      .catch(() => setRefused(true))
    return () => {
      gone = true
      window.clearTimeout(timer)
      for (const track of stream?.getTracks() ?? []) track.stop()
    }
  }, [])
  return (
    <Dialog open onClose={onClose} title={t('count.scan')}>
      {refused ? (
        <p role="alert" className="text-danger">
          {t('count.camera_refused')}
        </p>
      ) : (
        <video ref={video} muted playsInline className="w-full rounded-card" aria-label={t('count.scan')} />
      )}
    </Dialog>
  )
}
