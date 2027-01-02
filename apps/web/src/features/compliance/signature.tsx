import { type PointerEvent, useRef } from 'react'
import { useT } from '@/shared/i18n'
import { Button } from '@/shared/ui'

/** A name signed with a finger, kept as a picture with the record. Black on white, as on paper. */
export function SignaturePad({ onChange }: { onChange: (picture: File | null) => void }) {
  const t = useT('compliance')
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const pen = () => canvas.current?.getContext('2d')
  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    return [
      ((e.clientX - box.left) * e.currentTarget.width) / box.width,
      ((e.clientY - box.top) * e.currentTarget.height) / box.height,
    ] as const
  }
  const start = (e: PointerEvent<HTMLCanvasElement>) => {
    const context = pen()
    if (!context) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drawing.current = true
    context.lineWidth = 3
    context.lineCap = 'round'
    context.beginPath()
    context.moveTo(...at(e))
  }
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return
    const context = pen()
    context?.lineTo(...at(e))
    context?.stroke()
  }
  const end = () => {
    if (!drawing.current) return
    drawing.current = false
    const drawn = canvas.current
    if (!drawn) return
    // A picture without a background would vanish on a dark screen.
    const sheet = document.createElement('canvas')
    sheet.width = drawn.width
    sheet.height = drawn.height
    const context = sheet.getContext('2d')
    if (!context) return
    context.fillStyle = 'white'
    context.fillRect(0, 0, sheet.width, sheet.height)
    context.drawImage(drawn, 0, 0)
    sheet.toBlob((blob) => onChange(blob && new File([blob], 'signature.png', { type: 'image/png' })))
  }
  return (
    <div className="grid gap-2">
      <p className="font-medium">{t('check.signature')}</p>
      <canvas
        ref={canvas}
        width={600}
        height={180}
        aria-label={t('check.signature')}
        role="img"
        className="w-full touch-none rounded-card border border-line bg-white"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
      />
      <div>
        <Button
          variant="quiet"
          onClick={() => {
            const drawn = canvas.current
            if (drawn) pen()?.clearRect(0, 0, drawn.width, drawn.height)
            onChange(null)
          }}
        >
          {t('check.sign_again')}
        </Button>
      </div>
    </div>
  )
}
