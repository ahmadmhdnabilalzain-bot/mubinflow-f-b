import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { decryptFile, encryptFile, passphrase } from './copy.ts'
import { workFolder } from './test-support.ts'

const work = workFolder()
afterAll(() => work.remove())

const key = 'ab'.repeat(32)
const file = (name: string) => path.join(work.path, name)
const openssl = (direction: '-e' | '-d', from: string, to: string) =>
  execFileSync('openssl', [
    'enc',
    '-aes-256-cbc',
    '-pbkdf2',
    '-md',
    'sha256',
    '-iter',
    '100000',
    direction,
    '-pass',
    `pass:${passphrase(key)}`,
    '-in',
    from,
    '-out',
    to,
  ])

describe('the encrypted copy', () => {
  const text = 'a guest is allergic to peanuts\n'.repeat(5_000)

  it('gives nothing away and opens with the recovery key', async () => {
    writeFileSync(file('plain'), text)
    await encryptFile(file('plain'), file('copy'), key)
    expect(readFileSync(file('copy')).includes('peanuts')).toBe(false)
    await decryptFile(file('copy'), file('back'), key)
    expect(readFileSync(file('back'), 'utf8')).toBe(text)
  })

  it('refuses a wrong key', async () => {
    await expect(decryptFile(file('copy'), file('no'), 'cd'.repeat(32))).rejects.toThrow('Wrong recovery key')
  })

  it('is what openssl writes and reads, as the Linux server does', async () => {
    openssl('-d', file('copy'), file('by-openssl'))
    expect(readFileSync(file('by-openssl'), 'utf8')).toBe(text)
    openssl('-e', file('plain'), file('from-openssl'))
    await decryptFile(file('from-openssl'), file('from-openssl.back'), key)
    expect(readFileSync(file('from-openssl.back'), 'utf8')).toBe(text)
  })

  it('copes with an empty file', async () => {
    writeFileSync(file('empty'), '')
    await encryptFile(file('empty'), file('empty.enc'), key)
    await decryptFile(file('empty.enc'), file('empty.back'), key)
    expect(readFileSync(file('empty.back'), 'utf8')).toBe('')
  })
})
