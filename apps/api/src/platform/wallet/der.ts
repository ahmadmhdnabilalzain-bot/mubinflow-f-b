/** As much of DER as signing a wallet pass takes (ITU-T X.690). */

export function der(tag: number, ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content)
  const length: number[] = []
  for (let n = body.length; n > 0; n = Math.floor(n / 256)) length.unshift(n % 256)
  const head = body.length < 128 ? [tag, body.length] : [tag, 0x80 | length.length, ...length]
  return Buffer.concat([Buffer.from(head), body])
}

export const sequence = (...items: Buffer[]) => der(0x30, ...items)
/** The items of a SET stand in the order of their bytes. */
export const set = (...items: Buffer[]) => der(0x31, ...[...items].sort(Buffer.compare))
export const integer = (value: number) => der(0x02, Buffer.from([value]))
export const octets = (value: Buffer) => der(0x04, value)
export const nothing = Buffer.from([0x05, 0x00])

export function oid(dotted: string): Buffer {
  const [a = 0, b = 0, ...rest] = dotted.split('.').map(Number)
  const bytes = [a * 40 + b]
  for (const part of rest) {
    const digits = [part % 128]
    for (let n = Math.floor(part / 128); n > 0; n = Math.floor(n / 128)) digits.unshift(128 + (n % 128))
    bytes.push(...digits)
  }
  return der(0x06, Buffer.from(bytes))
}

/** One element starting at an offset: its whole bytes, and where its content is. */
export function read(bytes: Buffer, at: number): { tag: number; whole: Buffer; start: number; end: number } {
  const tag = bytes[at] as number
  const first = bytes[at + 1] as number
  let length = first
  let start = at + 2
  if (first & 0x80) {
    const count = first & 0x7f
    length = 0
    for (let i = 0; i < count; i++) length = length * 256 + (bytes[start + i] as number)
    start += count
  }
  return { tag, whole: bytes.subarray(at, start + length), start, end: start + length }
}

/** Who issued a certificate and under which number, which is how a signature names its signer. */
export function issuerAndSerial(certificate: Buffer): Buffer {
  const signed = read(certificate, read(certificate, 0).start)
  let part = read(certificate, signed.start)
  // The version comes first where it is written at all.
  if (part.tag === 0xa0) part = read(certificate, part.end)
  const serial = part.whole
  const algorithm = read(certificate, part.end)
  const issuer = read(certificate, algorithm.end)
  return sequence(issuer.whole, serial)
}
