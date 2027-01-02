import { createHmac, randomBytes } from 'node:crypto'

export const newApiKey = (sandbox: boolean) =>
  `mfk_${sandbox ? 'test' : 'live'}_${randomBytes(32).toString('base64url')}`
export const newSigningSecret = () => `whsec_${randomBytes(32).toString('base64url')}`

/** Enough to tell two keys apart, far too little to use one. */
export const hintOf = (key: string) => key.slice(0, 13)

/**
 * What the receiver checks: HMAC-SHA256, with the secret, of the time, a full stop and the body exactly as sent. The
 * time is inside so that a captured message cannot be passed off as new.
 */
export function signatureHeader(secret: string, body: string, at: Date): string {
  const seconds = Math.floor(at.getTime() / 1000)
  const mac = createHmac('sha256', secret).update(`${seconds}.${body}`).digest('hex')
  return `t=${seconds},v1=${mac}`
}

/** How long to wait before each further try, in minutes. After the last one the message has failed. */
export const RETRY_MINUTES = [1, 5, 30, 120, 720, 1440] as const
