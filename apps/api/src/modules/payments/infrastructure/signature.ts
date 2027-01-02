import { createHmac, timingSafeEqual } from 'node:crypto'

export const hmacHex = (secret: string, text: string) =>
  createHmac('sha256', secret).update(text).digest('hex')

/** Compares two signatures in constant time. */
export function sameSignature(given: string, expected: string): boolean {
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
