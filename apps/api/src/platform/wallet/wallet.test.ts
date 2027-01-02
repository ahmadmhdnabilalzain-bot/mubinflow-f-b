import { execFileSync } from 'node:child_process'
import { createPublicKey, verify } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type AppleKeys, applePass } from './apple.ts'
import type { WalletCard } from './card.ts'
import { googleSaveUrl } from './google.ts'

const card: WalletCard = {
  kind: 'gift_card',
  serial: 'order-1',
  venue: 'Palm Kitchen',
  title: 'Gift card',
  language: 'en',
  barcode: 'AAAA-BBBB-CCCC-DDDD',
  fields: [
    { key: 'amount', label: 'Value', value: 'AED 100.00' },
    { key: 'code', label: 'Code', value: 'AAAA-BBBB-CCCC-DDDD' },
  ],
  color: '#aa3300',
}

let folder: string
let keys: AppleKeys
const openssl = (...args: string[]) => execFileSync('openssl', args, { cwd: folder, stdio: 'pipe' })

// A throwaway authority stands in for Apple's, so that the signature can be checked by somebody else's code.
beforeAll(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'wallet-'))
  openssl(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'ca.key',
    '-out',
    'ca.pem',
    '-days',
    '30',
    '-subj',
    '/CN=Test WWDR',
  )
  openssl(
    'req',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-keyout',
    'pass.key',
    '-out',
    'pass.csr',
    '-subj',
    '/CN=Pass Type ID: pass.test/OU=TEAM123',
  )
  openssl(
    'x509',
    '-req',
    '-in',
    'pass.csr',
    '-CA',
    'ca.pem',
    '-CAkey',
    'ca.key',
    '-set_serial',
    '0x7fa1b2c3d4e5',
    '-out',
    'pass.pem',
    '-days',
    '30',
  )
  const pem = (name: string) => readFileSync(path.join(folder, name), 'utf8')
  keys = {
    certificate: pem('pass.pem'),
    key: pem('pass.key'),
    wwdr: pem('ca.pem'),
    passTypeId: 'pass.test',
    teamId: 'TEAM123',
  }
})
afterAll(() => rmSync(folder, { recursive: true, force: true }))

describe('an Apple Wallet pass', () => {
  it('lists the fingerprint of every file and signs the list so that openssl accepts it', () => {
    const files = applePass(card, keys, new Date('2027-01-02T08:00:00Z'))
    const named = Object.fromEntries(files.map((f) => [f.name, f.data]))
    expect(Object.keys(named).sort()).toEqual([
      'icon.png',
      'icon@2x.png',
      'manifest.json',
      'pass.json',
      'signature',
    ])
    const manifest = JSON.parse(String(named['manifest.json'])) as Record<string, string>
    expect(Object.keys(manifest).sort()).toEqual(['icon.png', 'icon@2x.png', 'pass.json'])
    writeFileSync(path.join(folder, 'manifest.json'), named['manifest.json'] as Buffer)
    writeFileSync(path.join(folder, 'signature'), named.signature as Buffer)
    const check = () =>
      openssl(
        'smime',
        '-verify',
        '-inform',
        'DER',
        '-in',
        'signature',
        '-content',
        'manifest.json',
        '-CAfile',
        'ca.pem',
        '-purpose',
        'any',
        '-binary',
        '-out',
        'checked',
      )
    expect(check).not.toThrow()
    writeFileSync(path.join(folder, 'manifest.json'), `${named['manifest.json']} `)
    expect(check).toThrow()
  })

  it('says what the card is, and carries the code to scan', () => {
    const [pass] = applePass(card, keys, new Date())
    expect(JSON.parse(String(pass?.data))).toMatchObject({
      passTypeIdentifier: 'pass.test',
      teamIdentifier: 'TEAM123',
      serialNumber: 'order-1',
      organizationName: 'Palm Kitchen',
      backgroundColor: 'rgb(170, 51, 0)',
      barcodes: [{ message: 'AAAA-BBBB-CCCC-DDDD' }],
      storeCard: { primaryFields: [{ value: 'AED 100.00' }] },
    })
  })

  it('is left unsigned where the seller has no keys yet', () => {
    expect(applePass(card, null, new Date()).map((f) => f.name)).not.toContain('signature')
  })
})

describe('a Google Wallet link', () => {
  it('carries the card, signed by the service account', () => {
    const url = googleSaveUrl(
      card,
      { issuerId: '338', serviceEmail: 's@x.iam', key: keys.key },
      'https://x.test',
    )
    const [head, body, signature] = url.replace('https://pay.google.com/gp/v/save/', '').split('.') as [
      string,
      string,
      string,
    ]
    const publicKey = createPublicKey(keys.certificate)
    expect(
      verify('sha256', Buffer.from(`${head}.${body}`), publicKey, Buffer.from(signature, 'base64url')),
    ).toBe(true)
    const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
    expect(claims).toMatchObject({ iss: 's@x.iam', aud: 'google', typ: 'savetowallet' })
    expect(claims.payload.genericObjects[0]).toMatchObject({
      id: '338.order-1',
      classId: '338.mubinflow_gift_card',
      barcode: { value: 'AAAA-BBBB-CCCC-DDDD' },
    })
  })
})
