import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { backupFiles, bucketFrom, fetchBack, ship } from './ship.ts'

/** What is sent and what is not. The signature itself was tried against a real S3 server: docs/HOSTING.md. */

const folder = mkdtempSync(path.join(tmpdir(), 'mf-ship-'))
const stored = new Map<string, Buffer>()
const order: string[] = []
let refuse = false
let breakPart = 0
let aborted = 0
const parts = new Map<number, Buffer>()
let server: Server
let endpoint = ''

beforeAll(async () => {
  mkdirSync(path.join(folder, 'files', 'ab'), { recursive: true })
  writeFileSync(path.join(folder, 'mubinflow-2027-01-01-043000.dump'), 'first dump')
  writeFileSync(path.join(folder, 'mubinflow-2027-01-02-043000.dump.partial'), 'half')
  writeFileSync(path.join(folder, 'files', 'ab', 'photo.enc'), 'photo')
  server = createServer((request, response) => {
    const key = request.url ?? ''
    if (refuse || !request.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=key/')) {
      return response.writeHead(403).end('AccessDenied')
    }
    if (request.method === 'HEAD') {
      const there = stored.get(key)
      return there
        ? response.writeHead(200, { 'content-length': there.length }).end()
        : response.writeHead(404).end()
    }
    if (request.method === 'GET') {
      const url = new URL(key, 'http://storage')
      if (url.searchParams.get('list-type') === '2') {
        // One name a page, as a long bucket comes in pages.
        const names = [...stored.keys()].map((k) => k.replace('/backups/', '')).sort()
        const at = Number(url.searchParams.get('continuation-token') ?? 0)
        const name = names[at] as string
        const more = at + 1 < names.length ? `<NextContinuationToken>${at + 1}</NextContinuationToken>` : ''
        const size = stored.get(`/backups/${name}`)?.length
        return response
          .writeHead(200)
          .end(`<r><Contents><Key>${name}</Key><Size>${size}</Size></Contents>${more}</r>`)
      }
      return response.writeHead(200).end(stored.get(key))
    }
    const chunks: Buffer[] = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      const { pathname, searchParams } = new URL(key, 'http://storage')
      const number = Number(searchParams.get('partNumber'))
      if (request.method === 'DELETE') {
        aborted += 1
        parts.clear()
      } else if (searchParams.has('uploads')) {
        return response.writeHead(200).end('<r><UploadId>up+1/=</UploadId></r>')
      } else if (number) {
        if (number === breakPart) return response.writeHead(500).end('broke')
        parts.set(number, Buffer.concat(chunks))
        return response.writeHead(200, { etag: `"part-${number}"` }).end()
      } else if (searchParams.has('uploadId')) {
        // Put together in the order the list names, as the storage does.
        const named = [
          ...Buffer.concat(chunks)
            .toString()
            .matchAll(/<PartNumber>(\d+)<\/PartNumber>/g),
        ]
        stored.set(pathname, Buffer.concat(named.map((n) => parts.get(Number(n[1])) as Buffer)))
      } else {
        stored.set(key, Buffer.concat(chunks))
        order.push(key)
      }
      response.writeHead(200).end()
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(() => {
  server.close()
  rmSync(folder, { recursive: true, force: true })
})

const bucket = () =>
  bucketFrom({
    MF_S3_ENDPOINT: endpoint,
    MF_S3_REGION: 'me-central-1',
    MF_S3_BUCKET: 'backups',
    MF_S3_ACCESS_KEY: 'key',
    MF_S3_SECRET_KEY: 'secret',
    MF_S3_PREFIX: 'cloud/',
  })

describe('backups sent to object storage', () => {
  it('sends the stored files first, then the dumps, and never a half-written one', async () => {
    expect(backupFiles(folder)).toEqual(['files/ab/photo.enc', 'mubinflow-2027-01-01-043000.dump'])
    expect(await ship(bucket(), folder)).toEqual({ sent: 2, newest: 'mubinflow-2027-01-01-043000.dump' })
    expect(order).toEqual([
      '/backups/cloud/files/ab/photo.enc',
      '/backups/cloud/mubinflow-2027-01-01-043000.dump',
    ])
    expect(stored.get('/backups/cloud/files/ab/photo.enc')?.toString()).toBe('photo')
  })

  it('sends each only once, and again one that arrived cut short', async () => {
    expect((await ship(bucket(), folder)).sent).toBe(0)
    stored.set('/backups/cloud/files/ab/photo.enc', Buffer.from('ph'))
    expect((await ship(bucket(), folder)).sent).toBe(1)
  })

  it('sends a large file in parts, and leaves nothing behind when a part fails', async () => {
    stored.clear()
    const dump = '/backups/cloud/mubinflow-2027-01-01-043000.dump'
    // "first dump" in parts of four bytes: three parts.
    breakPart = 3
    await expect(ship(bucket(), folder, 5)).resolves.toMatchObject({ sent: 2 })
    expect(stored.get(dump)?.toString()).toBe('first dump')
    stored.clear()
    await expect(ship(bucket(), folder, 4)).rejects.toThrow('500')
    expect(aborted).toBe(1)
    expect(stored.has(dump)).toBe(false)
    breakPart = 0
    await ship(bucket(), folder, 4)
    expect(stored.get(dump)?.toString()).toBe('first dump')
  })

  it('brings back the stored files and the newest dump, and nothing with a name of its own choosing', async () => {
    stored.clear()
    stored.set('/backups/cloud/files/ab/photo.enc', Buffer.from('photo'))
    stored.set('/backups/cloud/mubinflow-2027-01-01-043000.dump', Buffer.from('old'))
    stored.set('/backups/cloud/mubinflow-2027-01-02-043000.dump', Buffer.from('new'))
    stored.set('/backups/cloud/other.txt', Buffer.from('not ours'))
    const back = mkdtempSync(path.join(tmpdir(), 'mf-back-'))
    expect(await fetchBack(bucket(), back)).toBe('mubinflow-2027-01-02-043000.dump')
    expect(backupFiles(back)).toEqual(['files/ab/photo.enc', 'mubinflow-2027-01-02-043000.dump'])
    expect(readFileSync(path.join(back, 'files', 'ab', 'photo.enc'), 'utf8')).toBe('photo')
    rmSync(back, { recursive: true, force: true })
  })

  it('says so when the storage refuses, and names what is missing from the settings', async () => {
    refuse = true
    await expect(ship(bucket(), folder)).rejects.toThrow('403')
    expect(() => bucketFrom({})).toThrow('Set MF_S3_ENDPOINT')
  })
})
