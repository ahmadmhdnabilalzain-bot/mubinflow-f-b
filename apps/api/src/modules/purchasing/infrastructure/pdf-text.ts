/**
 * The text layer of a PDF, as rows of cells from the top of each page down. A scan has no text layer and gives no rows.
 * Nothing is sent anywhere.
 */
import { bytesOf, dictOf, nameOf, opOf, PdfFile, type PdfValue, Scanner } from './pdf-syntax.ts'

interface Font {
  /** Bytes per character code. */
  size: 1 | 2
  unicode: Map<number, string>
  /** In thousandths of the font size. */
  widths: Map<number, number>
  width: number
}
interface Piece {
  x: number
  y: number
  end: number
  height: number
  text: string
}
type Matrix = [number, number, number, number, number, number]
type Resources = Map<string, PdfValue> | undefined

const MAX_PAGES = 10
const MAX_PIECES = 20_000
const MAX_OPERATORS = 500_000
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

const times = (a: Matrix, b: Matrix): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
]
const matrixOf = (v: PdfValue | undefined): Matrix | undefined =>
  Array.isArray(v) && v.length === 6 && v.every((n) => typeof n === 'number') ? (v as Matrix) : undefined
const codeOf = (bytes: Buffer) => bytes.reduce((n, b) => n * 256 + b, 0)
const utf16 = (bytes: Buffer) => {
  let out = ''
  for (let i = 0; i + 1 < bytes.length; i += 2)
    out += String.fromCharCode(((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0))
  return out || String.fromCharCode(bytes[0] ?? 32)
}

/** The table a font carries to say which letter each of its codes stands for. */
function readCmap(source: string, into: Map<number, string>): 1 | 2 | undefined {
  const scanner = new Scanner(source)
  let size: 1 | 2 | undefined
  let args: PdfValue[] = []
  for (let n = 0; n < MAX_OPERATORS; n++) {
    const value = scanner.value()
    if (value === undefined) break
    const op = opOf(value)
    if (op === undefined) {
      args.push(value)
      continue
    }
    if (op === 'endcodespacerange') size = (bytesOf(args[0])?.length ?? 1) > 1 ? 2 : 1
    else if (op === 'endbfchar') {
      for (let i = 0; i + 1 < args.length; i += 2) {
        const from = bytesOf(args[i])
        const to = bytesOf(args[i + 1])
        if (from && to) into.set(codeOf(from), utf16(to))
      }
    } else if (op === 'endbfrange') {
      for (let i = 0; i + 2 < args.length; i += 3) {
        const low = bytesOf(args[i])
        const high = bytesOf(args[i + 1])
        const target = args[i + 2]
        if (!low || !high) continue
        const first = codeOf(low)
        const last = Math.min(codeOf(high), first + 4_096)
        for (let code = first; code <= last && into.size < 70_000; code++) {
          if (Array.isArray(target)) {
            const one = bytesOf(target[code - first])
            if (one) into.set(code, utf16(one))
          } else {
            const text = utf16(bytesOf(target) ?? Buffer.alloc(2))
            const end = text.charCodeAt(text.length - 1) + (code - first)
            into.set(code, text.slice(0, -1) + String.fromCharCode(end))
          }
        }
      }
    }
    args = []
  }
  return size
}

function readFont(pdf: PdfFile, value: PdfValue | undefined): Font {
  const dict = pdf.dict(value)
  const composite = nameOf(dict?.get('Subtype')) === 'Type0'
  const font: Font = {
    size: composite ? 2 : 1,
    unicode: new Map(),
    widths: new Map(),
    width: composite ? 1_000 : 500,
  }
  const cmap = pdf.decode(pdf.object(dict?.get('ToUnicode')))
  if (cmap) font.size = readCmap(cmap.toString('latin1'), font.unicode) ?? font.size
  if (composite) {
    const list = pdf.resolve(dict?.get('DescendantFonts'))
    const inner = pdf.dict(Array.isArray(list) ? list[0] : undefined)
    const fallback = pdf.resolve(inner?.get('DW'))
    if (typeof fallback === 'number') font.width = fallback
    const w = pdf.resolve(inner?.get('W'))
    if (Array.isArray(w)) {
      for (let i = 0; i < w.length && font.widths.size < 70_000; ) {
        const first = w[i] as number
        const next = pdf.resolve(w[i + 1])
        if (Array.isArray(next)) {
          for (const [at, n] of next.entries()) font.widths.set(first + at, n as number)
          i += 2
        } else {
          const last = Math.min(next as number, first + 4_096)
          for (let code = first; code <= last; code++) font.widths.set(code, w[i + 2] as number)
          i += 3
        }
      }
    }
  } else {
    const first = pdf.resolve(dict?.get('FirstChar'))
    const widths = pdf.resolve(dict?.get('Widths'))
    if (typeof first === 'number' && Array.isArray(widths)) {
      for (const [at, w] of widths.entries()) font.widths.set(first + at, w as number)
    }
  }
  return font
}

class Reader {
  readonly pieces: Piece[] = []
  private operators = 0
  private readonly fonts = new Map<PdfValue, Font>()
  private readonly pdf: PdfFile
  constructor(pdf: PdfFile) {
    this.pdf = pdf
  }

  private font(resources: Resources, name: string): Font {
    const entry = this.pdf.dict(resources?.get('Font'))?.get(name) ?? null
    let font = this.fonts.get(entry)
    if (!font) {
      font = readFont(this.pdf, entry)
      this.fonts.set(entry, font)
    }
    return font
  }

  run(source: string, resources: Resources, start: Matrix, depth: number): void {
    const scanner = new Scanner(source)
    const saved: Matrix[] = []
    let ctm = start
    let line: Matrix = IDENTITY
    let tm: Matrix = IDENTITY
    let font: Font | undefined
    let size = 1
    let leading = 0
    let charSpace = 0
    let wordSpace = 0
    let stretch = 1
    let args: PdfValue[] = []
    // Some programs say what a run of shapes reads as, which is right where the font's own table is not.
    const said: ({ text: string; used: boolean } | null)[] = []

    const move = (x: number, y: number) => {
      line = times([1, 0, 0, 1, x, y], line)
      tm = line
    }
    const shift = (by: number) => {
      tm = times([1, 0, 0, 1, by, 0], tm)
    }
    const show = (bytes: Buffer) => {
      if (!font) return
      let text = ''
      let advance = 0
      for (let i = 0; i + font.size <= bytes.length; i += font.size) {
        const code = codeOf(bytes.subarray(i, i + font.size))
        text += font.unicode.get(code) ?? (font.size === 1 ? String.fromCharCode(code) : '')
        const width = font.widths.get(code) ?? font.width
        advance +=
          ((width / 1_000) * size + charSpace + (code === 32 && font.size === 1 ? wordSpace : 0)) * stretch
      }
      const actual = said.findLast((s) => s !== null)
      if (actual) {
        // Several letters drawn as one shape are turned round here, as the row is turned round again later.
        text = actual.used ? '' : RTL.test(actual.text) ? [...actual.text].reverse().join('') : actual.text
        actual.used = true
      }
      const at = times(tm, ctm)
      shift(advance)
      const after = times(tm, ctm)
      if (this.pieces.length < MAX_PIECES) {
        this.pieces.push({
          x: at[4],
          y: at[5],
          end: after[4],
          height: Math.abs(size * Math.hypot(at[2], at[3])),
          text,
        })
      }
    }

    for (;;) {
      const value = scanner.value()
      if (value === undefined || this.operators > MAX_OPERATORS) return
      const op = opOf(value)
      if (op === undefined) {
        if (args.length < 64) args.push(value)
        continue
      }
      this.operators++
      const n = (i: number) => (typeof args[i] === 'number' ? (args[i] as number) : 0)
      if (op === 'q') saved.push(ctm)
      else if (op === 'Q') ctm = saved.pop() ?? ctm
      else if (op === 'cm') ctm = times(matrixOf(args) ?? IDENTITY, ctm)
      else if (op === 'BMC') said.push(null)
      else if (op === 'BDC') {
        const bytes = bytesOf(dictOf(args[1])?.get('ActualText'))
        said.push(bytes ? { text: utf16(bytes.subarray(bytes[0] === 0xfe ? 2 : 0)), used: false } : null)
      } else if (op === 'EMC') said.pop()
      else if (op === 'BT') {
        line = IDENTITY
        tm = IDENTITY
      } else if (op === 'Tf') {
        font = this.font(resources, nameOf(args[0]) ?? '')
        size = n(1)
      } else if (op === 'Td') move(n(0), n(1))
      else if (op === 'TD') {
        leading = -n(1)
        move(n(0), n(1))
      } else if (op === 'Tm') {
        line = matrixOf(args) ?? IDENTITY
        tm = line
      } else if (op === 'TL') leading = n(0)
      else if (op === 'T*') move(0, -leading)
      else if (op === 'Tc') charSpace = n(0)
      else if (op === 'Tw') wordSpace = n(0)
      else if (op === 'Tz') stretch = n(0) / 100
      else if (op === 'Tj') show(bytesOf(args[0]) ?? Buffer.alloc(0))
      else if (op === "'" || op === '"') {
        if (op === '"') {
          wordSpace = n(0)
          charSpace = n(1)
        }
        move(0, -leading)
        show(bytesOf(args.at(-1)) ?? Buffer.alloc(0))
      } else if (op === 'TJ' && Array.isArray(args[0])) {
        for (const part of args[0]) {
          if (typeof part === 'number') shift((-part / 1_000) * size * stretch)
          else show(bytesOf(part) ?? Buffer.alloc(0))
        }
      } else if (op === 'ID') {
        // The bytes of a small picture inside the page are not operators.
        const end = /[\s]EI(?=[\s]|$)/g
        end.lastIndex = scanner.at
        scanner.at = end.exec(source) ? end.lastIndex : source.length
      } else if (op === 'Do' && depth < 4) {
        const object = this.pdf.object(this.pdf.dict(resources?.get('XObject'))?.get(nameOf(args[0]) ?? ''))
        const dict = this.pdf.dict(object?.value)
        if (nameOf(dict?.get('Subtype')) === 'Form') {
          this.run(
            this.pdf.decode(object)?.toString('latin1') ?? '',
            this.pdf.dict(dict?.get('Resources')) ?? resources,
            times(matrixOf(dict?.get('Matrix')) ?? IDENTITY, ctm),
            depth + 1,
          )
        }
      }
      args = []
    }
  }
}

/** The pages in their order, each with what it may use. */
function pagesOf(pdf: PdfFile): { contents: string; resources: Resources }[] {
  let root: PdfValue | undefined
  for (const object of pdf.all()) {
    const dict = pdf.dict(object.value)
    if (nameOf(dict?.get('Type')) === 'Catalog') root = dict?.get('Pages')
  }
  const pages: { contents: string; resources: Resources }[] = []
  const seen = new Set<PdfValue>()
  const walk = (node: PdfValue | undefined, inherited: Resources, depth: number) => {
    const dict = pdf.dict(node)
    if (!dict || depth > 20 || pages.length >= MAX_PAGES || seen.has(dict as never)) return
    seen.add(dict as never)
    const resources = pdf.dict(dict.get('Resources')) ?? inherited
    const kids = pdf.resolve(dict.get('Kids'))
    if (Array.isArray(kids)) {
      for (const kid of kids) walk(kid, resources, depth + 1)
      return
    }
    const entry = dict.get('Contents')
    const list = pdf.resolve(entry)
    const parts = Array.isArray(list) ? list : [entry]
    const contents = parts.map((p) => pdf.decode(pdf.object(p))?.toString('latin1') ?? '').join('\n')
    pages.push({ contents, resources })
  }
  walk(root, undefined, 0)
  return pages
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/
const RTL_ALL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/g
/** Latin words and figures read left to right even in Arabic writing; everything between them does not. */
const RUNS =
  /[A-Za-z0-9\u0660-\u0669][A-Za-z0-9\u0660-\u0669.,/%-]*(?: [A-Za-z0-9][A-Za-z0-9.,/%-]*)*|[^A-Za-z0-9\u0660-\u0669]+/g

/**
 * Letters on a page are placed left to right, so Arabic comes out backwards. This turns its runs round, and on an
 * Arabic page puts the runs themselves in reading order.
 */
function logical(cell: string, arabicPage: boolean): string {
  if (!RTL.test(cell)) return cell
  const runs = (cell.match(RUNS) ?? []).map((r) =>
    /^[A-Za-z0-9\u0660-\u0669]/.test(r) ? r : [...r].reverse().join(''),
  )
  if (arabicPage) runs.reverse()
  return runs.join('').normalize('NFKC').replace(/\s+/g, ' ').trim()
}

function rowsOf(pieces: Piece[]): string[][] {
  const all = pieces.map((p) => p.text).join('')
  const arabicPage = (all.match(RTL_ALL)?.length ?? 0) > (all.match(/[A-Za-z]/g)?.length ?? 0)
  const sorted = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: Piece[][] = []
  for (const piece of sorted) {
    const last = lines.at(-1)
    const first = last?.[0]
    if (first && Math.abs(first.y - piece.y) <= Math.max(first.height, piece.height) * 0.5) last?.push(piece)
    else lines.push([piece])
  }
  return lines.map((line) => {
    const cells: string[] = []
    let end = Number.NEGATIVE_INFINITY
    let spaced = false
    for (const piece of line.sort((a, b) => a.x - b.x)) {
      // A space drawn on its own does not bridge two columns, however wide it is.
      if (piece.text && !piece.text.trim()) {
        spaced = true
        continue
      }
      const gap = piece.x - end
      if (cells.length === 0 || gap > piece.height * 0.9) cells.push(piece.text)
      else cells[cells.length - 1] += `${spaced || gap > piece.height * 0.17 ? ' ' : ''}${piece.text}`
      end = piece.end
      spaced = false
    }
    if (arabicPage) cells.reverse()
    return cells.map((c) => logical(c.replace(/\s+/g, ' ').trim(), arabicPage)).filter(Boolean)
  })
}

export function pdfRows(data: Buffer): string[][] {
  // A locked file gives nothing readable.
  if (!data.subarray(0, 1_024).includes('%PDF') || data.includes('/Encrypt')) return []
  const pdf = new PdfFile(data)
  const rows: string[][] = []
  for (const page of pagesOf(pdf)) {
    const reader = new Reader(pdf)
    reader.run(page.contents, page.resources, IDENTITY, 0)
    rows.push(...rowsOf(reader.pieces))
  }
  return rows.filter((r) => r.length > 0)
}
