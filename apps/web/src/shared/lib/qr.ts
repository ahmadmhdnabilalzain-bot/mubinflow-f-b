import { encode } from 'uqr'

/** White modules around the code. Scanners need four. */
export const QUIET = 4

/**
 * The drawing of one table code. Level H recovers about a third of the code, so a card with sauce on it still scans.
 */
export function qrDrawing(url: string): { size: number; path: string } {
  const { data, size } = encode(url, { ecc: 'H', border: QUIET })
  let path = ''
  for (const [y, row] of data.entries()) {
    for (const [x, dark] of row.entries()) if (dark) path += `M${x} ${y}h1v1h-1z`
  }
  return { size, path }
}
