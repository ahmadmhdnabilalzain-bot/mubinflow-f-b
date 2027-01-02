/**
 * The cloud's half of https inside a venue: a venue server gets a name under the product's domain, pointed at its
 * address in the venue's network, and a certificate for it. The venue makes the key and only sends the request.
 */
import { createHash, createPrivateKey, createPublicKey } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { CertificateAnswer, CertificateRequest } from '@mubinflow/contracts'
import type { z } from 'zod'
import { LETS_ENCRYPT, newKey, orderCertificate } from '../../../../../../deploy/box/acme.ts'
import { cloudflare, type DnsProvider, waitForRecord } from '../../../../../../deploy/box/dns.ts'
import { AppError } from '../../../platform/errors.ts'
import type { Services } from '../../../platform/services.ts'
import { mustServe, type VenuePeer } from './serve-venue.ts'

export interface VenueDns {
  provider: DnsProvider
  visible: (name: string, value: string) => Promise<void>
  pauseMs?: number
}

const replaced = new WeakMap<Services, VenueDns>()
/** For another name service than Cloudflare, and for tests. */
export const setVenueDns = (services: Services, dns: VenueDns) => void replaced.set(services, dns)

function dnsOf(services: Services): VenueDns | null {
  const token = services.config.venueDnsToken
  return replaced.get(services) ?? (token ? { provider: cloudflare(token), visible: waitForRecord } : null)
}

/** The same for a branch whichever computer stands in it, and telling nothing about whose it is. */
const nameFor = (peer: VenuePeer, domain: string) =>
  `v${createHash('sha256').update(`${peer.companyId}/${peer.branchId}`).digest('hex').slice(0, 20)}.${domain}`

async function accountKey(services: Services) {
  const file = path.join(services.config.dataDir, 'acme-account.pem')
  await mkdir(path.dirname(file), { recursive: true })
  const fresh = newKey().privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  // "wx": whoever writes first wins, and everybody reads that one.
  await writeFile(file, fresh, { flag: 'wx', mode: 0o600 }).catch(() => undefined)
  const privateKey = createPrivateKey(await readFile(file, 'utf8'))
  return { privateKey, publicKey: createPublicKey(privateKey) }
}

/** One order at a time for each venue: authorities count them. */
const underWay = new Set<string>()

export async function venueCertificate(
  services: Services,
  peer: VenuePeer,
  request: z.output<typeof CertificateRequest>,
): Promise<z.input<typeof CertificateAnswer>> {
  mustServe(peer)
  const domain = services.config.venueDomain
  const dns = dnsOf(services)
  if (!domain || !dns) return { name: null, certificate: null }
  const name = nameFor(peer, domain)
  await dns.provider.point(name, request.address)
  if (!request.csr) return { name, certificate: null }
  if (underWay.has(name)) throw new AppError(503, 'busy', 'A certificate is being made for this venue')
  underWay.add(name)
  try {
    const certificate = await orderCertificate(
      {
        name,
        directoryUrl: services.config.acmeDirectory ?? LETS_ENCRYPT,
        account: await accountKey(services),
        dns: dns.provider,
        visible: dns.visible,
        ...(dns.pauseMs === undefined ? {} : { pauseMs: dns.pauseMs }),
      },
      Buffer.from(request.csr, 'base64url'),
    )
    return { name, certificate }
  } finally {
    underWay.delete(name)
  }
}
