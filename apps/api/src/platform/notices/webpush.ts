import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from 'node:crypto'

/**
 * Web Push from our own server: the message is encrypted so that only the browser can read it (RFC 8291, aes128gcm),
 * and the push service is told who sends it with a signed token (VAPID, RFC 8292). No outside library or account.
 */

export interface VapidKeys {
  /** Uncompressed point, base64url: what the browser subscribes with. */
  publicKey: string
  privateKey: string
}

const b64 = (data: Buffer) => data.toString('base64url')
const bytes = (text: string) => Buffer.from(text, 'base64url')

export function generateVapidKeys(): VapidKeys {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return { publicKey: b64(ecdh.getPublicKey()), privateKey: b64(ecdh.getPrivateKey()) }
}

/** The Authorization header for one push service. The token is good for twelve hours. */
export function vapidAuthorization(endpoint: string, keys: VapidKeys, subject: string, now: Date): string {
  const point = bytes(keys.publicKey)
  const key = createPrivateKey({
    format: 'jwk',
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: keys.privateKey,
      x: b64(point.subarray(1, 33)),
      y: b64(point.subarray(33, 65)),
    },
  })
  const part = (value: object) => b64(Buffer.from(JSON.stringify(value)))
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + 12 * 3600,
    sub: subject,
  }
  const signed = `${part({ typ: 'JWT', alg: 'ES256' })}.${part(claims)}`
  const signature = sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' })
  return `vapid t=${signed}.${b64(signature)}, k=${keys.publicKey}`
}

const derive = (salt: Buffer, ikm: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', ikm, salt, info, length))

const RECORD_SIZE = 4096

/** given: fixed salt and sender key, for the standard's own example. Otherwise new ones for every message. */
export function encryptPush(
  payload: Buffer,
  subscription: { p256dh: string; auth: string },
  given: { salt?: Buffer; senderKey?: Buffer } = {},
): Buffer {
  if (payload.length > 3_000) throw new Error('A push message this long is not delivered')
  const receiver = bytes(subscription.p256dh)
  const sender = createECDH('prime256v1')
  if (given.senderKey) sender.setPrivateKey(given.senderKey)
  else sender.generateKeys()
  const senderPublic = sender.getPublicKey()
  const salt = given.salt ?? randomBytes(16)
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), receiver, senderPublic])
  const ikm = derive(bytes(subscription.auth), sender.computeSecret(receiver), info, 32)
  const key = derive(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16)
  const nonce = derive(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12)
  const cipher = createCipheriv('aes-128-gcm', key, nonce)
  // The byte 2 marks the last (and only) record.
  const body = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  const size = Buffer.alloc(4)
  size.writeUInt32BE(RECORD_SIZE)
  return Buffer.concat([salt, size, Buffer.from([senderPublic.length]), senderPublic, body])
}
