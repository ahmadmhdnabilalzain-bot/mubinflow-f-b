import { encode } from 'uqr'

/** White modules around the code. Scanners need four. */
const QUIET = 4

/** An address as a square a phone can scan. Black on white in every theme, or some cameras miss it. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const { data, size } = encode(value, { ecc: 'M', border: QUIET })
  let path = ''
  for (const [y, row] of data.entries()) {
    for (const [x, dark] of row.entries()) if (dark) path += `M${x} ${y}h1v1h-1z`
  }
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      className="size-56 bg-white text-black"
    >
      <path d={path} fill="currentColor" />
    </svg>
  )
}
