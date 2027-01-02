/** Keeps the certificate for https: gets one, renews it a month before it ends, and says how it stands. */
import { createPrivateKey, createPublicKey, X509Certificate } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { LETS_ENCRYPT, newKey, obtainCertificate } from './acme.ts'
import { cloudflare, type DnsProvider, duckdns, localAddress, waitForRecord } from './dns.ts'
import type { Certificate } from './front.ts'
import { folders, type Settings } from './settings.ts'
import { writeStatus } from './status.ts'

const DAY = 86_400_000
export const RENEW_BEFORE_DAYS = 30

export interface CertificateSetup {
  provider: DnsProvider
  directoryUrl: string
  visible: (name: string, value: string) => Promise<void>
  address: () => string | null
  pauseMs?: number
}

export function setupFor(s: Settings): CertificateSetup | null {
  if (!s.httpsName || !s.httpsProvider || !s.httpsToken) return null
  return {
    provider: s.httpsProvider === 'duckdns' ? duckdns(s.httpsToken) : cloudflare(s.httpsToken),
    directoryUrl: LETS_ENCRYPT,
    visible: waitForRecord,
    address: localAddress,
  }
}

const filesOf = (s: Settings) => {
  const directory = folders(s.home).certificates
  return {
    directory,
    account: path.join(directory, 'account.pem'),
    key: path.join(directory, 'server.key'),
    cert: path.join(directory, 'server.pem'),
  }
}

/**
 * Takes the certificate the app got from the cloud (apps/api, certificate-keeper.ts) into use, and says how it stands:
 * when it changed, and once a day. Returns what to remember for the next look.
 */
export async function useCloudCertificate(
  directory: string,
  status: string,
  secure: (certificate: Certificate) => Promise<void>,
  last: { cert: string; noted: number },
  now = new Date(),
): Promise<{ cert: string; noted: number }> {
  const file = path.join(directory, 'cloud-certificate.json')
  if (!existsSync(file)) return last
  const saved = JSON.parse(readFileSync(file, 'utf8')) as Certificate & { name: string }
  const changed = saved.cert !== last.cert
  if (!changed && now.getTime() - last.noted < DAY) return last
  if (changed) await secure({ key: saved.key, cert: saved.cert })
  const ends = new Date(new X509Certificate(saved.cert).validTo)
  writeStatus(status, 'certificate', true, `${ends.toISOString()} ${saved.name}`)
  return { cert: saved.cert, noted: now.getTime() }
}

export function savedCertificate(s: Settings): (Certificate & { ends: Date }) | null {
  const files = filesOf(s)
  if (!existsSync(files.cert) || !existsSync(files.key)) return null
  const cert = readFileSync(files.cert, 'utf8')
  const read = new X509Certificate(cert)
  // A certificate for another name, after the name was changed, is none.
  if (s.httpsName && !read.checkHost(s.httpsName)) return null
  return { cert, key: readFileSync(files.key, 'utf8'), ends: new Date(read.validTo) }
}

function write(file: string, text: string): void {
  writeFileSync(`${file}.new`, text, { mode: 0o600 })
  renameSync(`${file}.new`, file)
}

function accountKey(file: string) {
  if (!existsSync(file)) write(file, newKey().privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())
  const privateKey = createPrivateKey(readFileSync(file, 'utf8'))
  return { privateKey, publicKey: createPublicKey(privateKey) }
}

/** The certificate to use now: the saved one, or a new one when that is missing or about to end. */
export async function ensureCertificate(
  s: Settings,
  setup = setupFor(s),
  now = new Date(),
): Promise<Certificate | null> {
  const saved = savedCertificate(s)
  if (!setup) return saved
  const files = filesOf(s)
  const { status } = folders(s.home)
  // The computer may have got another address from the router since yesterday.
  const address = setup.address()
  if (address) await setup.provider.point(s.httpsName, address).catch(() => undefined)
  if (saved && saved.ends.getTime() - now.getTime() > RENEW_BEFORE_DAYS * DAY) {
    writeStatus(status, 'certificate', true, saved.ends.toISOString())
    return saved
  }
  try {
    mkdirSync(files.directory, { recursive: true, mode: 0o700 })
    const issued = await obtainCertificate({
      name: s.httpsName,
      directoryUrl: setup.directoryUrl,
      account: accountKey(files.account),
      dns: setup.provider,
      visible: setup.visible,
      ...(setup.pauseMs === undefined ? {} : { pauseMs: setup.pauseMs }),
    })
    const ends = new Date(new X509Certificate(issued.cert).validTo)
    write(files.key, issued.key)
    write(files.cert, issued.cert)
    writeStatus(status, 'certificate', true, ends.toISOString())
    return issued
  } catch (error) {
    writeStatus(status, 'certificate', false, (error as Error).message)
    // The old one goes on working while it lasts.
    return saved
  }
}
