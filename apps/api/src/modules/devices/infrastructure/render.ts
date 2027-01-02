import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { encode } from 'uqr'
import { ean13Bars } from '../domain/barcode.ts'
import type { Dots } from '../domain/escpos.ts'
import type { Row, Size } from '../domain/paper.ts'

/**
 * Draws rows onto thermal paper. sharp's text engine (Pango with HarfBuzz) joins Arabic letters and orders mixed lines,
 * and the font comes with the program, so a bare server prints the same as a developer's machine.
 */
const FONTS = {
  regular: fileURLToPath(new URL('./fonts/DejaVuSans.ttf', import.meta.url)),
  bold: fileURLToPath(new URL('./fonts/DejaVuSans-Bold.ttf', import.meta.url)),
}
/** Dot size of the letters on 203 dpi paper, about 2.8, 3.5 and 5 mm. */
const PX: Record<Size, number> = { 1: 22, 2: 28, 3: 42 }
const GAP = 6
const ARABIC = /[\u0590-\u08ff\ufb1d-\ufefc]/
const LETTER = /\p{L}/u

const escapeMarkup = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

interface Ink {
  width: number
  /** What the line takes on paper: the same for any words of one size. */
  height: number
  data: Uint8Array
  /** Rows of `data` above the line, such as the marks over Arabic letters. */
  above: number
}

const rightToLeft = (s: string) => ARABIC.test([...s].find((c) => LETTER.test(c)) ?? '')

async function pango(line: string, px: number, bold: boolean): Promise<Ink> {
  const { data, info } = await sharp({
    text: {
      text: escapeMarkup(line),
      font: `DejaVu Sans${bold ? ' Bold' : ''} ${px}px`,
      fontfile: bold ? FONTS.bold : FONTS.regular,
      dpi: 72,
    },
  })
    .toColourspace('b-w')
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { width: info.width, height: info.height, data, above: 0 }
}

const barHeights = new Map<string, Promise<number>>()

/** How tall a line is: as tall as the font's bar. Measured once, as it is the same for the whole life of the program. */
function lineHeight(px: number, bold: boolean): Promise<number> {
  const key = `${px}${bold}`
  const known = barHeights.get(key) ?? pango('|', px, bold).then((ink) => ink.height)
  barHeights.set(key, known)
  return known
}

/**
 * One line with a steady baseline. The engine trims pictures to the ink, so a bar is drawn in front and cut off again:
 * its top is the top of the line, whatever the words are. What reaches higher or lower runs into the gap between lines.
 */
async function line(value: string, px: number, bold: boolean): Promise<Ink> {
  const rtl = rightToLeft(value)
  const ink = await pango(`${rtl ? '\u200f' : '\u200e'}|\u2003${value}`, px, bold)
  const empty = (x: number) => {
    for (let y = 0; y < ink.height; y++) if ((ink.data[y * ink.width + x] as number) > 0) return false
    return true
  }
  // From the side the bar is on: past the bar, then past the space behind it.
  const step = rtl ? -1 : 1
  let x = rtl ? ink.width - 1 : 0
  while (x >= 0 && x < ink.width && empty(x)) x += step
  let above = ink.height
  while (x >= 0 && x < ink.width && !empty(x)) {
    for (let y = 0; y < above; y++) if ((ink.data[y * ink.width + x] as number) > 0) above = y
    x += step
  }
  while (x >= 0 && x < ink.width && empty(x)) x += step
  const from = rtl ? 0 : Math.min(x, ink.width)
  const to = rtl ? Math.max(x + 1, 0) : ink.width
  const width = Math.max(to - from, 0)
  const data = new Uint8Array(width * ink.height)
  for (let y = 0; y < ink.height; y++)
    data.set(ink.data.subarray(y * ink.width + from, y * ink.width + to), y * width)
  return { width, height: await lineHeight(px, bold), data, above }
}

/** Breaks between words so that every line fits. A word longer than the paper is broken where it must be. */
async function wrap(value: string, px: number, bold: boolean, max: number): Promise<Ink[]> {
  const whole = await line(value, px, bold)
  if (whole.width <= max) return [whole]
  const out: Ink[] = []
  let rest = value.split(/\s+/).filter(Boolean)
  while (rest.length) {
    let take = 1
    let ink = await line(rest[0] as string, px, bold)
    while (take < rest.length) {
      const longer = await line(rest.slice(0, take + 1).join(' '), px, bold)
      if (longer.width > max) break
      ink = longer
      take += 1
    }
    if (ink.width > max) {
      const word = rest[0] as string
      let cut = word.length - 1
      while (cut > 1 && (await line(word.slice(0, cut), px, bold)).width > max) cut -= 1
      out.push(await line(word.slice(0, cut), px, bold))
      rest = [word.slice(cut), ...rest.slice(1)]
      continue
    }
    out.push(ink)
    rest = rest.slice(take)
  }
  return out
}

class Sheet {
  readonly width: number
  height = 0
  #data: Uint8Array

  constructor(width: number) {
    this.width = width
    this.#data = new Uint8Array(width * 1024)
  }

  grow(by: number): number {
    const top = this.height
    this.height += by
    if (this.height * this.width > this.#data.length) {
      const bigger = new Uint8Array(Math.max(this.#data.length * 2, this.height * this.width))
      bigger.set(this.#data)
      this.#data = bigger
    }
    return top
  }

  fill(x: number, y: number, w: number, h: number, value = 1): void {
    for (let row = y; row < y + h; row++)
      this.#data.fill(value, row * this.width + x, row * this.width + x + w)
  }

  draw(ink: Ink, left: number, top: number, value = 1): void {
    for (let y = 0; y * ink.width < ink.data.length; y++) {
      const down = top + y - ink.above
      if (down < 0) continue
      for (let x = 0; x < ink.width; x++) {
        const at = left + x
        // Thin strokes would vanish at a higher threshold.
        if (at >= 0 && at < this.width && (ink.data[y * ink.width + x] as number) > 100) {
          this.#data[down * this.width + at] = value
        }
      }
    }
  }

  dots(): Dots {
    return { width: this.width, height: this.height, data: this.#data.subarray(0, this.width * this.height) }
  }
}

const place = (width: number, ink: number, align: 'start' | 'center' | 'end', rtl: boolean) => {
  if (align === 'center') return Math.max(0, Math.floor((width - ink) / 2))
  // "start" follows the writing: Arabic lines begin at the right.
  return (align === 'start') !== rtl ? 0 : Math.max(0, width - ink)
}

async function row(sheet: Sheet, item: Row): Promise<void> {
  const { width } = sheet
  if (item.type === 'rule') {
    const top = sheet.grow(14)
    sheet.fill(0, top + 6, width, 2)
  } else if (item.type === 'space') {
    sheet.grow(14)
  } else if (item.type === 'text') {
    const lines = await wrap(item.text, PX[item.size ?? 1], item.bold ?? false, width)
    for (const ink of lines) {
      const top = sheet.grow(ink.height + GAP)
      sheet.draw(ink, place(width, ink.width, item.align ?? 'start', rightToLeft(item.text)), top)
    }
  } else if (item.type === 'banner') {
    const lines = await wrap(item.text, PX[2], true, width - 20)
    for (const ink of lines) {
      const top = sheet.grow(ink.height + 12)
      sheet.fill(0, top, width, ink.height + 12)
      sheet.draw(ink, place(width, ink.width, 'center', false), top + 6, 0)
    }
    sheet.grow(GAP)
  } else if (item.type === 'pair') {
    const px = PX[item.size ?? 1]
    const right = await line(item.right, px, item.bold ?? false)
    // A figure too wide to sit beside any words gets its own line.
    const beside = right.width <= width * 0.6
    const room = beside ? width - right.width - 16 : width
    const left = await wrap(item.left, px, item.bold ?? false, room)
    for (const [i, ink] of left.entries()) {
      const top = sheet.grow(Math.max(ink.height, i === 0 && beside ? right.height : 0) + GAP)
      sheet.draw(ink, 0, top)
      if (i === 0 && beside) sheet.draw(right, width - right.width, top)
    }
    if (!beside) {
      for (const ink of await wrap(item.right, px, item.bold ?? false, width)) {
        sheet.draw(ink, width - ink.width, sheet.grow(ink.height + GAP))
      }
    }
  } else if (item.type === 'qr') {
    // Level M survives a fold; four white modules around it are what scanners need.
    const { data, size } = encode(item.data, { ecc: 'M', border: 4 })
    const module = Math.max(3, Math.floor(Math.min(width, 380) / size))
    const left = Math.max(0, Math.floor((width - size * module) / 2))
    const top = sheet.grow(size * module)
    for (const [y, cells] of data.entries()) {
      for (const [x, dark] of cells.entries()) {
        if (dark) sheet.fill(left + x * module, top + y * module, module, module)
      }
    }
  } else {
    const bars = ean13Bars(item.digits)
    const thin = Math.floor((width - 40) / bars.length)
    const top = sheet.grow(92)
    const left = Math.floor((width - bars.length * thin) / 2)
    for (const [i, bar] of [...bars].entries())
      if (bar === '1') sheet.fill(left + i * thin, top + 8, thin, 80)
    const digits = await line(item.digits, PX[1], false)
    sheet.draw(digits, place(width, digits.width, 'center', false), sheet.grow(digits.height + GAP))
  }
}

export async function render(rows: readonly Row[], widthDots: number): Promise<Dots> {
  const sheet = new Sheet(widthDots)
  sheet.grow(8)
  for (const item of rows) await row(sheet, item)
  sheet.grow(16)
  return sheet.dots()
}

/** The same picture as a PNG, for screens and the browser's printer. */
export async function picture(dots: Dots): Promise<Buffer> {
  const grey = Buffer.from(dots.data.map((d) => (d ? 0 : 255)))
  return sharp(grey, { raw: { width: dots.width, height: dots.height, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toBuffer()
}
