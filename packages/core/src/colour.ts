/**
 * A restaurant chooses any colour it likes; guests must still be able to read. The colour is darkened until text in it,
 * and white text on it, both reach the contrast of WCAG AA for normal text (4.5 to 1).
 */

export interface BrandColours {
  /** Buttons, links and prices. White text is readable on it, and it is readable on every light page colour. */
  brand: string
  brandStrong: string
  /** A pale tint for boxes that brand and ink text both sit on. */
  brandSoft: string
  onBrand: string
}

type Rgb = [number, number, number]

const WHITE: Rgb = [255, 255, 255]
const BLACK: Rgb = [0, 0, 0]
/** The darkest light background the guests' pages use (canvas). */
const PAGE: Rgb = [244, 246, 244]
export const MIN_CONTRAST = 4.5

const parse = (hex: string): Rgb | null => {
  const found = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!found?.[1]) return null
  const value = Number.parseInt(found[1], 16)
  return [value >> 16, (value >> 8) & 255, value & 255]
}
const toHex = (rgb: Rgb) => `#${rgb.map((c) => c.toString(16).padStart(2, '0')).join('')}`
/** part of `other` mixed into `colour`. */
const mix = (colour: Rgb, other: Rgb, part: number): Rgb =>
  colour.map((c, i) => Math.round(c + ((other[i] as number) - c) * part)) as Rgb

const luminance = (rgb: Rgb) => {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The contrast between two colours written as #rrggbb, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(parse(a) ?? BLACK), luminance(parse(b) ?? BLACK)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const soft = (brand: Rgb) => mix(brand, WHITE, 0.88)

const readable = (brand: Rgb) =>
  [WHITE, PAGE, soft(brand)].every((back) => contrast(toHex(brand), toHex(back)) >= MIN_CONTRAST)

/** Null when the colour is not one we understand: the system's own colour stays then. */
export function brandColours(hex: string | null | undefined): BrandColours | null {
  let colour = hex ? parse(hex) : null
  if (!colour) return null
  for (let part = 0.04; !readable(colour) && part <= 1; part += 0.04) {
    colour = mix(parse(hex as string) as Rgb, BLACK, Math.min(part, 1))
  }
  return {
    brand: toHex(colour),
    brandStrong: toHex(mix(colour, BLACK, 0.2)),
    brandSoft: toHex(soft(colour)),
    onBrand: toHex(WHITE),
  }
}

/** The colour roles of the theme that a brand replaces. */
export function brandStyle(hex: string | null | undefined): Record<string, string> {
  const c = brandColours(hex)
  return c
    ? {
        '--c-brand': c.brand,
        '--c-brand-strong': c.brandStrong,
        '--c-brand-soft': c.brandSoft,
        '--c-on-brand': c.onBrand,
      }
    : {}
}
