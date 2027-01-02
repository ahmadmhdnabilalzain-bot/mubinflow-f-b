import { createPrivateKey, sign } from 'node:crypto'
import type { WalletCard } from './card.ts'

/**
 * Google Wallet's "save" link: the card itself, signed with the seller's service account, inside the address
 * (developers.google.com/wallet/generic, read 2027-01-02). Not tried with Google: that takes an issuer account.
 */

export interface GoogleKeys {
  issuerId: string
  serviceEmail: string
  /** The service account's private key, as PEM. */
  key: string
}

const SAVE = 'https://pay.google.com/gp/v/save/'

const base64 = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

export function googleSaveUrl(card: WalletCard, keys: GoogleKeys | null, origin: string): string {
  const issuer = keys?.issuerId ?? 'practice'
  const classId = `${issuer}.mubinflow_${card.kind}`
  const text = (value: string) => ({ defaultValue: { language: card.language, value } })
  const object = {
    id: `${issuer}.${card.serial.replace(/[^\w.-]/g, '_')}`,
    classId,
    cardTitle: text(card.venue),
    header: text(card.title),
    ...(card.color ? { hexBackgroundColor: card.color } : {}),
    ...(card.barcode
      ? { barcode: { type: 'QR_CODE', value: card.barcode, alternateText: card.barcode } }
      : {}),
    textModulesData: card.fields.map((f) => ({ id: f.key, header: f.label, body: f.value })),
    ...(card.expiresAt ? { validTimeInterval: { end: { date: card.expiresAt } } } : {}),
  }
  const claims = {
    iss: keys?.serviceEmail ?? 'practice@mubinflow.invalid',
    aud: 'google',
    typ: 'savetowallet',
    origins: [origin],
    payload: { genericClasses: [{ id: classId }], genericObjects: [object] },
  }
  const head = base64({ alg: keys ? 'RS256' : 'none', typ: 'JWT' })
  const body = `${head}.${base64(claims)}`
  const signature = keys
    ? sign('sha256', Buffer.from(body), createPrivateKey(keys.key)).toString('base64url')
    : ''
  return `${SAVE}${body}.${signature}`
}
