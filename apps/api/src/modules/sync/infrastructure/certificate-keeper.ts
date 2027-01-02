/**
 * The venue's half: keeps a certificate for the name the cloud gave this server, in a file the front door reads. It is
 * asked for a month before it ends, so a venue stays reachable by phones for weeks without internet.
 */
import { createPrivateKey, X509Certificate } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { newKey } from '../../../../../../deploy/box/acme.ts'
import { certificateRequest } from '../../../../../../deploy/box/der.ts'
import { localAddress } from '../../../../../../deploy/box/dns.ts'
import type { CloudClient } from './cloud-client.ts'

export const CLOUD_CERTIFICATE = 'cloud-certificate.json'
const RENEW_BEFORE_MS = 30 * 86_400_000

interface Saved {
  name: string
  key: string
  cert: string
}

const read = async (file: string): Promise<Saved | null> =>
  readFile(file, 'utf8').then(
    (text) => JSON.parse(text) as Saved,
    () => null,
  )

/** Returns the name phones open, or null when the cloud offers none. */
export async function keepCertificate(
  client: Pick<CloudClient, 'certificate'>,
  directory: string,
  now: Date,
  address: string | null = process.env.MF_LAN_ADDRESS || localAddress(),
): Promise<string | null> {
  if (!address) return null
  const { name } = await client.certificate({ address })
  if (!name) return null
  const file = path.join(directory, CLOUD_CERTIFICATE)
  const saved = await read(file)
  const ends = saved?.name === name ? Date.parse(new X509Certificate(saved.cert).validTo) : 0
  if (ends - now.getTime() > RENEW_BEFORE_MS) return name
  const pair = newKey()
  const csr = certificateRequest(name, pair.privateKey, pair.publicKey).toString('base64url')
  const { certificate } = await client.certificate({ address, csr })
  if (!certificate) return name
  const key = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  // Refuse one that does not belong to the key, rather than break the front door with it.
  if (!new X509Certificate(certificate).checkPrivateKey(createPrivateKey(key))) {
    throw new Error('The certificate does not belong to this server')
  }
  await mkdir(directory, { recursive: true })
  await writeFile(`${file}.new`, JSON.stringify({ name, key, cert: certificate }), { mode: 0o600 })
  await rename(`${file}.new`, file)
  return name
}
