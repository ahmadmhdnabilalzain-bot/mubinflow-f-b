/**
 * Fetching a new version by itself. Off unless an address and a public key are set. The address serves a small signed
 * description; only a package whose signature matches the key, and whose content matches the description, is unpacked.
 */
import { createHash, createPublicKey, verify } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { must, run } from './database.ts'

export interface Manifest {
  version: string
  url: string
  sha256: string
  /** Ed25519 over "version\nurl\nsha256", in base64. */
  signature: string
}

export const signedText = (m: Pick<Manifest, 'version' | 'url' | 'sha256'>) =>
  `${m.version}\n${m.url}\n${m.sha256}`

/** publicKey: the base64 of the key's DER form, one line, as it is written into the settings. */
export function signedByUs(manifest: Manifest, publicKey: string): boolean {
  const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' })
  return verify(null, Buffer.from(signedText(manifest)), key, Buffer.from(manifest.signature, 'base64'))
}

/** Versions are dates with the commit, such as 2027.01.31-abc1234: a later one sorts later. */
const newer = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true }) > 0

/**
 * Unpacks a newer version into the folder of versions and returns its folder, or null when there is none. A download
 * that is not what was signed leaves nothing behind.
 */
export async function fetchNewer(options: {
  address: string
  publicKey: string
  have: string
  directory: string
}): Promise<string | null> {
  const { address, publicKey, have, directory } = options
  const answer = await fetch(address, { signal: AbortSignal.timeout(30_000) })
  if (!answer.ok) throw new Error(`The update address answers ${answer.status}`)
  const manifest = (await answer.json()) as Manifest
  if (!/^[\w.-]+$/.test(manifest.version) || !signedByUs(manifest, publicKey)) {
    throw new Error('The description of the new version is not signed by us')
  }
  if (!newer(manifest.version, have)) return null
  const release = path.join(directory, manifest.version)
  if (existsSync(release)) return null
  mkdirSync(directory, { recursive: true })
  const archive = path.join(directory, `${manifest.version}.package`)
  const unpacked = `${release}.unpacking`
  try {
    const download = await fetch(manifest.url, { signal: AbortSignal.timeout(30 * 60_000) })
    if (!download.ok || !download.body) throw new Error(`The new version answers ${download.status}`)
    const sum = createHash('sha256')
    const counted = new Transform({
      transform(chunk, _encoding, done) {
        sum.update(chunk)
        done(null, chunk)
      },
    })
    await pipeline(Readable.fromWeb(download.body as never), counted, createWriteStream(archive))
    if (sum.digest('hex') !== manifest.sha256) throw new Error('The downloaded version is damaged')
    rmSync(unpacked, { recursive: true, force: true })
    mkdirSync(unpacked, { recursive: true })
    // Windows' own tar reads zip files too; the package is a zip or a tar.
    await must(run('tar', ['-xf', archive, '-C', unpacked]), 'unpacking')
    renameSync(unpacked, release)
    return release
  } finally {
    rmSync(archive, { force: true })
    rmSync(unpacked, { recursive: true, force: true })
  }
}
