import { qrDrawing } from '@/shared/lib/qr.ts'

/** An address as a code a phone can scan. Black on white in every theme: scanners read that best. */
export function QrCode({ value, className }: { value: string; className?: string }) {
  const { size, path } = qrDrawing(value)
  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={value}
      data-qr={value}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  )
}
