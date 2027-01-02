/**
 * The few parts of the PDF file format needed to get its text out: values, objects and their streams. An uploaded file
 * is hostile until shown otherwise, so everything here is bounded.
 */
import { inflateSync } from 'node:zlib'

export type PdfValue =
  | number
  | boolean
  | null
  | { name: string }
  | { bytes: Buffer }
  | { ref: number }
  | { op: string }
  | PdfValue[]
  | PdfDict
export interface PdfDict {
  dict: Map<string, PdfValue>
}
export interface PdfObject {
  value: PdfValue
  stream?: Buffer
}

const MAX_OBJECTS = 20_000
const MAX_STREAM = 8 * 1024 * 1024
const MAX_INFLATED = 32 * 1024 * 1024
const MAX_DEPTH = 40

const SPACE = /[\0\t\n\f\r ]/
const DELIMITER = /[\0\t\n\f\r ()<>[\]{}/%]/
const ESCAPES: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, f: 12, '(': 40, ')': 41, '\\': 92 }

/** Reads values from PDF source, which is handled as one byte per character. */
export class Scanner {
  at = 0
  readonly text: string
  constructor(text: string) {
    this.text = text
  }

  skip(): void {
    for (;;) {
      const c = this.text[this.at]
      if (c === undefined) return
      if (SPACE.test(c)) this.at++
      else if (c === '%') {
        while (this.at < this.text.length && !/[\r\n]/.test(this.text[this.at] ?? '')) this.at++
      } else return
    }
  }

  private word(): string {
    const start = this.at
    while (this.at < this.text.length && !DELIMITER.test(this.text[this.at] ?? '')) this.at++
    return this.text.slice(start, this.at)
  }

  private literal(): { bytes: Buffer } {
    const out: number[] = []
    let open = 1
    this.at++
    while (this.at < this.text.length) {
      let c = this.text[this.at++] ?? ''
      if (c === '\\') {
        c = this.text[this.at++] ?? ''
        const octal = /^[0-7]{1,3}/.exec(this.text.slice(this.at - 1, this.at + 2))?.[0]
        if (octal) {
          out.push(Number.parseInt(octal, 8) & 255)
          this.at += octal.length - 1
        } else if (c === '\r' || c === '\n') {
          if (c === '\r' && this.text[this.at] === '\n') this.at++
        } else out.push(ESCAPES[c] ?? c.charCodeAt(0))
        continue
      }
      if (c === '(') open++
      if (c === ')' && --open === 0) break
      out.push(c.charCodeAt(0))
    }
    return { bytes: Buffer.from(out) }
  }

  private hex(): { bytes: Buffer } {
    const end = this.text.indexOf('>', this.at)
    const digits = this.text.slice(this.at + 1, end < 0 ? undefined : end).replace(/[^0-9a-f]/gi, '')
    this.at = end < 0 ? this.text.length : end + 1
    return { bytes: Buffer.from(digits.length % 2 ? `${digits}0` : digits, 'hex') }
  }

  /** The next value or operator, or undefined at the end. */
  value(depth = 0): PdfValue | undefined {
    this.skip()
    const c = this.text[this.at]
    if (c === undefined || depth > MAX_DEPTH) return undefined
    if (c === '(') return this.literal()
    if (c === '<') {
      if (this.text[this.at + 1] !== '<') return this.hex()
      this.at += 2
      const dict = new Map<string, PdfValue>()
      for (;;) {
        this.skip()
        if (this.text.startsWith('>>', this.at)) {
          this.at += 2
          return { dict }
        }
        const key = this.value(depth + 1)
        if (key === undefined) return { dict }
        const name = nameOf(key)
        if (name === undefined) continue
        dict.set(name, this.value(depth + 1) ?? null)
      }
    }
    if (c === '[') {
      this.at++
      const list: PdfValue[] = []
      for (;;) {
        this.skip()
        if (this.text[this.at] === ']') {
          this.at++
          return list
        }
        const item = this.value(depth + 1)
        if (item === undefined) return list
        list.push(item)
      }
    }
    if (c === '/') {
      this.at++
      return {
        name: this.word().replace(/#([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16))),
      }
    }
    const word = this.word()
    if (!word) {
      this.at++
      return this.value(depth)
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      // "12 0 R" points at another object.
      const ref = /^[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+R(?![^\0\t\n\f\r ()<>[\]{}/%])/.exec(
        this.text.slice(this.at, this.at + 24),
      )
      if (ref && /^\d+$/.test(word)) {
        this.at += ref[0].length
        return { ref: Number(word) }
      }
      return Number(word)
    }
    if (word === 'true' || word === 'false') return word === 'true'
    return word === 'null' ? null : { op: word }
  }
}

export const nameOf = (v: PdfValue | undefined): string | undefined =>
  v !== null && typeof v === 'object' && 'name' in v ? v.name : undefined
export const dictOf = (v: PdfValue | undefined): Map<string, PdfValue> | undefined =>
  v !== null && typeof v === 'object' && 'dict' in v ? v.dict : undefined
export const bytesOf = (v: PdfValue | undefined): Buffer | undefined =>
  v !== null && typeof v === 'object' && 'bytes' in v ? v.bytes : undefined
export const opOf = (v: PdfValue | undefined): string | undefined =>
  v !== null && typeof v === 'object' && 'op' in v ? v.op : undefined

export class PdfFile {
  private readonly objects = new Map<number, PdfObject>()
  private inflated = 0

  constructor(data: Buffer) {
    const text = data.toString('latin1')
    const header = /(\d+)[\0\t\n\f\r ]+\d+[\0\t\n\f\r ]+obj(?![^\0\t\n\f\r <[/(%])/g
    let end = 0
    for (let m = header.exec(text); m && this.objects.size < MAX_OBJECTS; m = header.exec(text)) {
      if (m.index < end) continue
      const scanner = new Scanner(text)
      scanner.at = m.index + m[0].length
      const value = scanner.value() ?? null
      scanner.skip()
      const object: PdfObject = { value }
      if (text.startsWith('stream', scanner.at)) {
        let start = scanner.at + 6
        if (text[start] === '\r') start++
        if (text[start] === '\n') start++
        const length = dictOf(value)?.get('Length')
        let stop = typeof length === 'number' ? start + length : -1
        if (stop < 0 || !/^\s*endstream/.test(text.slice(stop, stop + 20)))
          stop = text.indexOf('endstream', start)
        if (stop < 0) stop = text.length
        object.stream = data.subarray(start, stop)
        scanner.at = stop
      }
      // A later object with the same number is a newer version of it.
      this.objects.set(Number(m[1]), object)
      end = scanner.at
    }
    this.unpack()
  }

  /** Newer files keep most objects packed inside streams. */
  private unpack(): void {
    for (const object of [...this.objects.values()]) {
      const dict = dictOf(object.value)
      if (nameOf(dict?.get('Type')) !== 'ObjStm') continue
      const body = this.decode(object)?.toString('latin1')
      const count = dict?.get('N')
      const first = dict?.get('First')
      if (!body || typeof count !== 'number' || typeof first !== 'number') continue
      const head = new Scanner(body)
      for (let i = 0; i < count && this.objects.size < MAX_OBJECTS; i++) {
        const number = head.value()
        const offset = head.value()
        if (typeof number !== 'number' || typeof offset !== 'number') break
        const inner = new Scanner(body)
        inner.at = first + offset
        if (!this.objects.has(number)) this.objects.set(number, { value: inner.value() ?? null })
      }
    }
  }

  /** Follows references to the value itself. */
  resolve(v: PdfValue | undefined): PdfValue | undefined {
    let at = v
    for (let i = 0; i < 10 && at !== null && typeof at === 'object' && 'ref' in at; i++) {
      at = this.objects.get(at.ref)?.value
    }
    return at
  }

  dict(v: PdfValue | undefined): Map<string, PdfValue> | undefined {
    return dictOf(this.resolve(v))
  }

  object(v: PdfValue | undefined): PdfObject | undefined {
    return v !== null && typeof v === 'object' && 'ref' in v ? this.objects.get(v.ref) : undefined
  }

  all(): IterableIterator<PdfObject> {
    return this.objects.values()
  }

  /** The stream of an object as it was before packing. Only the usual compression is understood. */
  decode(object: PdfObject | undefined): Buffer | undefined {
    if (!object?.stream) return undefined
    const filter = this.resolve(dictOf(object.value)?.get('Filter'))
    const filters = filter === undefined || filter === null ? [] : Array.isArray(filter) ? filter : [filter]
    if (filters.length === 0) return object.stream.length > MAX_STREAM ? undefined : object.stream
    if (filters.length > 1 || !['FlateDecode', 'Fl'].includes(nameOf(filters[0]) ?? '')) return undefined
    if (this.inflated >= MAX_INFLATED) return undefined
    try {
      const out = inflateSync(object.stream, { maxOutputLength: MAX_STREAM })
      this.inflated += out.length
      return out
    } catch {
      return undefined
    }
  }
}
