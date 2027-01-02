/**
 * Used where versions are built, not in a venue. Writes the signed description of a package; publishes nothing.
 *
 *   node deploy/box/sign-release.ts keys
 *   MF_SIGNING_KEY=<private key> node deploy/box/sign-release.ts <package> <version> <address the package will have>
 */
import { createHash, createPrivateKey, generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { signedText } from './download.ts'

const [first, version, url] = process.argv.slice(2)
const say = (text: string) => process.stdout.write(`${text}\n`)

if (first === 'keys') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  say(
    `Public, goes into the settings of venues (MF_UPDATE_KEY): ${publicKey.export({ type: 'spki', format: 'der' }).toString('base64')}`,
  )
  say(
    `Private, keep it secret (MF_SIGNING_KEY): ${privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64')}`,
  )
} else {
  if (!first || !version || !url || !process.env.MF_SIGNING_KEY) {
    throw new Error('Use: sign-release.ts <package> <version> <address>, with MF_SIGNING_KEY set')
  }
  const key = createPrivateKey({
    key: Buffer.from(process.env.MF_SIGNING_KEY, 'base64'),
    format: 'der',
    type: 'pkcs8',
  })
  const about = { version, url, sha256: createHash('sha256').update(readFileSync(first)).digest('hex') }
  say(
    JSON.stringify({
      ...about,
      signature: sign(null, Buffer.from(signedText(about)), key).toString('base64'),
    }),
  )
}
