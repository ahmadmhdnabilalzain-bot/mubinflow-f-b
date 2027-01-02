import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * How a booking site signs a call: HMAC-SHA256, with the channel's secret, over "timestamp.operation.body". The operation
 * is part of it, so that a call cannot be replayed as another one.
 */

/** How far the caller's clock may be from ours. */
export const LEEWAY_SECONDS = 300

const macOf = (secret: string, timestamp: string, operation: string, body: string) =>
  createHmac('sha256', secret).update(`${timestamp}.${operation}.${body}`).digest('hex')

export function signCall(secret: string, operation: string, body: string, at: Date) {
  const timestamp = String(Math.floor(at.getTime() / 1000))
  return {
    'x-mf-timestamp': timestamp,
    'x-mf-signature': `sha256=${macOf(secret, timestamp, operation, body)}`,
  }
}

export function signatureFits(
  call: { timestamp: string; signature: string; operation: string; body: string },
  secret: string,
  now: Date,
): boolean {
  if (!/^\d{1,12}$/.test(call.timestamp)) return false
  if (Math.abs(now.getTime() / 1000 - Number(call.timestamp)) > LEEWAY_SECONDS) return false
  const expected = Buffer.from(`sha256=${macOf(secret, call.timestamp, call.operation, call.body)}`)
  const given = Buffer.from(call.signature.toLowerCase())
  return expected.length === given.length && timingSafeEqual(expected, given)
}
