import { execFileSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fetchNewer, type Manifest, signedText } from './download.ts'
import { defaults, folders } from './settings.ts'
import { workFolder } from './test-support.ts'
import { pruneVersions } from './versions.ts'

const work = workFolder()
const at = (...parts: string[]) => path.join(work.path, ...parts)
const ours = generateKeyPairSync('ed25519')
const theirs = generateKeyPairSync('ed25519')
const publicKey = ours.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')
let server: Server
let base = ''
let manifest: Manifest

const describedAs = (version: string, key = ours.privateKey, sum?: string): Manifest => {
  const about = {
    version,
    url: `${base}/package`,
    sha256:
      sum ??
      createHash('sha256')
        .update(readFileSync(at('package.tar')))
        .digest('hex'),
  }
  return { ...about, signature: sign(null, Buffer.from(signedText(about)), key).toString('base64') }
}
const ask = (have: string) =>
  fetchNewer({ address: `${base}/latest`, publicKey, have, directory: at('versions') })

beforeAll(async () => {
  mkdirSync(at('content'))
  writeFileSync(at('content', 'VERSION'), '2027.02.01-bbb')
  execFileSync('tar', ['-cf', at('package.tar'), '-C', at('content'), '.'])
  server = createServer((request, response) => {
    response.end(request.url === '/latest' ? JSON.stringify(manifest) : readFileSync(at('package.tar')))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`
})
afterAll(() => {
  server.close()
  work.remove()
})

describe('a new version fetched by itself', () => {
  it('is refused unless we signed exactly what arrives', async () => {
    manifest = describedAs('2027.02.01-bbb', theirs.privateKey)
    await expect(ask('2027.01.01-aaa')).rejects.toThrow('not signed by us')
    manifest = describedAs('2027.02.01-bbb', ours.privateKey, 'a'.repeat(64))
    await expect(ask('2027.01.01-aaa')).rejects.toThrow('damaged')
    expect(existsSync(at('versions', '2027.02.01-bbb'))).toBe(false)
    expect(readdirSync(at('versions'))).toEqual([])
  })

  it('is unpacked once, and only when it is newer', async () => {
    manifest = describedAs('2027.02.01-bbb')
    expect(await ask('2027.03.01-ccc')).toBeNull()
    expect(await ask('2027.01.01-aaa')).toBe(at('versions', '2027.02.01-bbb'))
    expect(readFileSync(at('versions', '2027.02.01-bbb', 'VERSION'), 'utf8')).toBe('2027.02.01-bbb')
    expect(await ask('2027.01.01-aaa')).toBeNull()
  })
})

describe('old versions', () => {
  it('go, except the one running, the way back and one that waits', () => {
    const settings = defaults(at('home'))
    const all = at('installed')
    mkdirSync(folders(settings.home).status, { recursive: true })
    for (const name of ['v1', 'v2', 'v3', 'v4']) {
      mkdirSync(path.join(all, name), { recursive: true })
      writeFileSync(path.join(all, name, 'VERSION'), name)
    }
    mkdirSync(path.join(all, 'not-a-version'))
    // Nothing is known yet: nothing goes.
    expect(pruneVersions(settings, all)).toEqual([])
    writeFileSync(folders(settings.home).previous, path.join(all, 'v2'))
    writeFileSync(folders(settings.home).current, path.join(all, 'v3'))
    writeFileSync(folders(settings.home).next, path.join(all, 'v4'))
    expect(pruneVersions(settings, all)).toEqual(['v1'])
    expect(readdirSync(all).sort()).toEqual(['not-a-version', 'v2', 'v3', 'v4'])
  })
})
