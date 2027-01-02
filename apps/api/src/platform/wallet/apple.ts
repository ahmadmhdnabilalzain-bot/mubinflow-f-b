import { createHash, createPrivateKey, sign, X509Certificate } from 'node:crypto'
import type { WalletCard } from './card.ts'
import { der, integer, issuerAndSerial, nothing, octets, oid, sequence, set } from './der.ts'
import { square } from './png.ts'

/**
 * Apple Wallet's .pkpass: a ZIP of the card, its pictures, a list of their fingerprints and a signature of that list
 * (developer.apple.com, "Wallet Passes", read 2027-01-02). Not tried on a device: that takes Apple's certificate.
 */

export interface AppleKeys {
  /** The pass type certificate and its key, and Apple's intermediate certificate, as PEM. */
  certificate: string
  key: string
  wwdr: string
  passTypeId: string
  teamId: string
}

const DEFAULT_COLOR = '#0f6a54'

function passJson(card: WalletCard, keys: Pick<AppleKeys, 'passTypeId' | 'teamId'>) {
  const color = /^#[0-9a-f]{6}$/i.test(card.color ?? '') ? (card.color as string) : DEFAULT_COLOR
  const rgb = [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16)).join(', ')
  const [first, ...rest] = card.fields
  const style = card.kind === 'booking' ? 'eventTicket' : 'storeCard'
  return {
    formatVersion: 1,
    passTypeIdentifier: keys.passTypeId,
    teamIdentifier: keys.teamId,
    serialNumber: card.serial,
    organizationName: card.venue,
    description: `${card.title} · ${card.venue}`,
    logoText: card.venue,
    backgroundColor: `rgb(${rgb})`,
    foregroundColor: 'rgb(255, 255, 255)',
    labelColor: 'rgb(255, 255, 255)',
    ...(card.expiresAt ? { expirationDate: card.expiresAt } : {}),
    ...(card.barcode
      ? {
          barcodes: [
            {
              format: 'PKBarcodeFormatQR',
              message: card.barcode,
              messageEncoding: 'iso-8859-1',
              altText: card.barcode,
            },
          ],
        }
      : {}),
    [style]: {
      headerFields: [{ key: 'kind', value: card.title }],
      primaryFields: first ? [first] : [],
      secondaryFields: rest,
    },
  }
}

/** A detached PKCS #7 signature (RFC 5652) with SHA-256 and RSA. */
export function signDetached(
  content: Buffer,
  keys: Pick<AppleKeys, 'certificate' | 'key' | 'wwdr'>,
  at: Date,
): Buffer {
  const certificate = new X509Certificate(keys.certificate).raw
  const sha256 = sequence(oid('2.16.840.1.101.3.4.2.1'), nothing)
  const time = at.toISOString().replace(/[-:T]/g, '').slice(2, 14)
  const attribute = (type: string, value: Buffer) => sequence(oid(type), set(value))
  const attributes = [
    attribute('1.2.840.113549.1.9.3', oid('1.2.840.113549.1.7.1')),
    attribute('1.2.840.113549.1.9.5', der(0x17, Buffer.from(`${time}Z`, 'ascii'))),
    attribute('1.2.840.113549.1.9.4', octets(createHash('sha256').update(content).digest())),
  ].sort(Buffer.compare)
  // Signed as a SET, sent with the tag that says which part of the signer it is.
  const signature = sign('sha256', der(0x31, ...attributes), createPrivateKey(keys.key))
  const signer = sequence(
    integer(1),
    issuerAndSerial(certificate),
    sha256,
    der(0xa0, ...attributes),
    sequence(oid('1.2.840.113549.1.1.1'), nothing),
    octets(signature),
  )
  const signed = sequence(
    integer(1),
    set(sha256),
    sequence(oid('1.2.840.113549.1.7.1')),
    der(0xa0, certificate, new X509Certificate(keys.wwdr).raw),
    set(signer),
  )
  return sequence(oid('1.2.840.113549.1.7.2'), der(0xa0, signed))
}

/** The files of a pass. Without keys there is no signature, and no phone takes it: that is only for trying out. */
export function applePass(
  card: WalletCard,
  keys: AppleKeys | null,
  at: Date,
): { name: string; data: Buffer }[] {
  const color = /^#[0-9a-f]{6}$/i.test(card.color ?? '') ? (card.color as string) : DEFAULT_COLOR
  const files = [
    {
      name: 'pass.json',
      data: Buffer.from(
        JSON.stringify(passJson(card, keys ?? { passTypeId: 'pass.practice.mubinflow', teamId: 'PRACTICE' })),
      ),
    },
    { name: 'icon.png', data: square(29, color) },
    { name: 'icon@2x.png', data: square(58, color) },
  ]
  const manifest = Buffer.from(
    JSON.stringify(
      Object.fromEntries(files.map((f) => [f.name, createHash('sha1').update(f.data).digest('hex')])),
    ),
  )
  files.push({ name: 'manifest.json', data: manifest })
  if (keys) files.push({ name: 'signature', data: signDetached(manifest, keys, at) })
  return files
}
