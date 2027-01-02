/** The few pieces of DER needed to ask a certificate authority for a certificate (PKCS#10). */
import { type KeyObject, sign } from 'node:crypto'

const length = (n: number): number[] => {
  if (n < 128) return [n]
  const bytes: number[] = []
  for (let rest = n; rest > 0; rest = Math.floor(rest / 256)) bytes.unshift(rest % 256)
  return [0x80 | bytes.length, ...bytes]
}

const part = (tag: number, ...content: Uint8Array[]): Buffer => {
  const body = Buffer.concat(content)
  return Buffer.concat([Buffer.from([tag, ...length(body.length)]), body])
}

const sequence = (...items: Uint8Array[]) => part(0x30, ...items)
const set = (...items: Uint8Array[]) => part(0x31, ...items)
const utf8 = (text: string) => part(0x0c, Buffer.from(text, 'utf8'))
const bits = (content: Uint8Array) => part(0x03, Buffer.from([0]), content)

export function oid(dotted: string): Buffer {
  const [first = 0, second = 0, ...rest] = dotted.split('.').map(Number)
  const bytes = [first * 40 + second]
  for (const value of rest) {
    const group = [value % 128]
    for (let high = Math.floor(value / 128); high > 0; high = Math.floor(high / 128)) {
      group.unshift(0x80 | (high % 128))
    }
    bytes.push(...group)
  }
  return part(0x06, Buffer.from(bytes))
}

/** A request for one name, signed with the key the certificate will belong to (elliptic curve P-256). */
export function certificateRequest(name: string, privateKey: KeyObject, publicKey: KeyObject): Buffer {
  const subject = sequence(set(sequence(oid('2.5.4.3'), utf8(name))))
  // The name browsers look at: subject alternative name, of the kind "DNS name".
  const names = sequence(part(0x82, Buffer.from(name, 'ascii')))
  const extensions = sequence(sequence(oid('2.5.29.17'), part(0x04, names)))
  const attributes = part(0xa0, sequence(oid('1.2.840.113549.1.9.14'), set(extensions)))
  const info = sequence(
    part(0x02, Buffer.from([0])),
    subject,
    publicKey.export({ type: 'spki', format: 'der' }),
    attributes,
  )
  const signature = sign('sha256', info, privateKey)
  return sequence(info, sequence(oid('1.2.840.10045.4.3.2')), bits(signature))
}
