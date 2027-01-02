/**
 * The few ESC/POS commands this system uses. Text is never sent as characters: printer fonts differ and Arabic in them
 * cannot be trusted, so a whole page goes as a picture.
 */
const ESC = 0x1b
const GS = 0x1d

/** One byte per dot, 0 is paper and 1 is black. */
export interface Dots {
  width: number
  height: number
  data: Uint8Array
}

/** Bands keep within the receive buffer of small printers. */
const BAND = 128

const join = (parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** GS v 0: a raster picture, eight dots to a byte, the leftmost in the highest bit. */
export function raster(dots: Dots): Uint8Array {
  const bytes = Math.ceil(dots.width / 8)
  const parts: Uint8Array[] = []
  for (let top = 0; top < dots.height; top += BAND) {
    const rows = Math.min(BAND, dots.height - top)
    const band = new Uint8Array(8 + bytes * rows)
    band.set([GS, 0x76, 0x30, 0, bytes & 0xff, bytes >> 8, rows & 0xff, rows >> 8])
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < dots.width; x++) {
        if (dots.data[(top + y) * dots.width + x]) {
          const at = 8 + y * bytes + (x >> 3)
          band[at] = (band[at] as number) | (0x80 >> (x & 7))
        }
      }
    }
    parts.push(band)
  }
  return join(parts)
}

export const INIT = Uint8Array.of(ESC, 0x40)
/** Feeds to the cutter and cuts, leaving a small bridge. */
export const CUT = Uint8Array.of(GS, 0x56, 0x42, 0x03)
/** Printers without a cutter: enough paper to tear off. */
export const FEED = Uint8Array.of(ESC, 0x64, 0x05)
/** The pulse on pin 2 that opens a drawer plugged into the printer. */
export const DRAWER = Uint8Array.of(ESC, 0x70, 0x00, 0x19, 0xfa)

export const page = (dots: Dots, options: { cut: boolean; drawer?: boolean }): Uint8Array =>
  join([INIT, ...(options.drawer ? [DRAWER] : []), raster(dots), options.cut ? CUT : FEED])

export const drawerOnly = (): Uint8Array => join([INIT, DRAWER])
