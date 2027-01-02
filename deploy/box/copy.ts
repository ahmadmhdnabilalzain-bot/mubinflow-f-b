/**
 * Encrypted copies for a USB drive or a network folder, so that a lost or stolen one gives nothing away. The format is
 * that of "openssl enc -aes-256-cbc -pbkdf2 -md sha256 -iter 100000", which deploy/nightly.sh uses too: either side can
 * read what the other wrote, also without these tools.
 */
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, renameSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const MAGIC = Buffer.from('Salted__')
const ITERATIONS = 100_000

export const passphrase = (secretKey: string) => `mubinflow-copy:${secretKey}`

const keyFor = (secretKey: string, salt: Buffer) => {
  const bytes = pbkdf2Sync(passphrase(secretKey), salt, ITERATIONS, 48, 'sha256')
  return { key: bytes.subarray(0, 32), iv: bytes.subarray(32) }
}

export async function encryptFile(from: string, to: string, secretKey: string): Promise<void> {
  const salt = randomBytes(8)
  const { key, iv } = keyFor(secretKey, salt)
  const cipher = createCipheriv('aes-256-cbc', key, iv)
  let started = false
  const head = new Transform({
    transform(chunk, _encoding, done) {
      if (!started) this.push(Buffer.concat([MAGIC, salt]))
      started = true
      done(null, chunk)
    },
    flush(done) {
      if (!started) this.push(Buffer.concat([MAGIC, salt]))
      done()
    },
  })
  await pipeline(createReadStream(from), cipher, head, createWriteStream(`${to}.partial`))
  renameSync(`${to}.partial`, to)
}

/** Whether a file is one of these. Backups made before they were encrypted are not. */
export async function isEncrypted(file: string): Promise<boolean> {
  const handle = await open(file, 'r')
  const head = Buffer.alloc(8)
  await handle.read(head, 0, 8, 0).finally(() => handle.close())
  return head.equals(MAGIC)
}

/** Fails with "wrong key or damaged file" rather than writing rubbish. */
export async function decryptFile(from: string, to: string, secretKey: string): Promise<void> {
  const handle = await open(from, 'r')
  const head = Buffer.alloc(16)
  await handle.read(head, 0, 16, 0).finally(() => handle.close())
  if (!head.subarray(0, 8).equals(MAGIC)) throw new Error(`${from} is not a MubinFlow copy`)
  const { key, iv } = keyFor(secretKey, head.subarray(8))
  try {
    await pipeline(
      createReadStream(from, { start: 16 }),
      createDecipheriv('aes-256-cbc', key, iv),
      createWriteStream(`${to}.partial`),
    )
  } catch (error) {
    throw new Error('Wrong recovery key, or the copy is damaged', { cause: error })
  }
  renameSync(`${to}.partial`, to)
}
