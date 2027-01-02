/**
 * Copies a cloud's backups to object storage in the same country: anything that speaks S3. The files are already
 * encrypted by the backup (nightly.sh), so the storage holds nothing readable. A file is sent once and never changed
 * or removed from here: how long old ones are kept is a rule of the bucket.
 *
 *   node deploy/box/ship.ts          every quarter of an hour, as the compose service "ship" does
 *   node deploy/box/ship.ts once
 *   node deploy/box/ship.ts fetch    onto a new machine: the newest dump and every stored file, for restore.sh
 */
import { createHash, createHmac } from 'node:crypto'
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  statSync,
} from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { writeStatus } from './status.ts'

export interface Bucket {
  /** https://s3.<region>.amazonaws.com, or a UAE provider's address. */
  endpoint: string
  region: string
  name: string
  accessKey: string
  secretKey: string
  prefix: string
}

const hex = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const hmac = (key: string | Buffer, data: string) => createHmac('sha256', key).update(data).digest()
const encoded = (part: string) =>
  encodeURIComponent(part).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/** AWS Signature Version 4 for one request, with the address written the "path style" every provider takes. */
export function signed(
  bucket: Bucket,
  method: string,
  key: string,
  headers: Record<string, string>,
  now: Date,
  query: Record<string, string> = {},
): { url: string; headers: Record<string, string> } {
  const base = new URL(bucket.endpoint)
  const pathname = `/${[bucket.name, ...`${bucket.prefix}${key}`.split('/')].map(encoded).join('/')}`
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = stamp.slice(0, 8)
  const all: Record<string, string> = {
    ...headers,
    host: base.host,
    'x-amz-content-sha256': headers['x-amz-content-sha256'] ?? 'UNSIGNED-PAYLOAD',
    'x-amz-date': stamp,
  }
  const names = Object.keys(all)
    .map((n) => n.toLowerCase())
    .sort()
  const value = (name: string) => Object.entries(all).find(([n]) => n.toLowerCase() === name)?.[1] ?? ''
  const search = Object.keys(query)
    .sort()
    .map((name) => `${encoded(name)}=${encoded(query[name] as string)}`)
    .join('&')
  const canonical = [
    method,
    pathname,
    search,
    ...names.map((n) => `${n}:${value(n).trim()}`),
    '',
    names.join(';'),
    value('x-amz-content-sha256'),
  ].join('\n')
  const scope = `${day}/${bucket.region}/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, hex(canonical)].join('\n')
  const signingKey = [day, bucket.region, 's3', 'aws4_request'].reduce<string | Buffer>(
    (secret, part) => hmac(secret, part),
    `AWS4${bucket.secretKey}`,
  )
  const signature = createHmac('sha256', signingKey).update(toSign).digest('hex')
  const { host: _, ...sent } = all
  return {
    url: `${base.origin}${pathname}${search && `?${search}`}`,
    headers: {
      ...sent,
      authorization: `AWS4-HMAC-SHA256 Credential=${bucket.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
    },
  }
}

async function there(bucket: Bucket, key: string, size: number): Promise<boolean> {
  const request = signed(bucket, 'HEAD', key, {}, new Date())
  const response = await fetch(request.url, { method: 'HEAD', headers: request.headers })
  if (response.status === 404) return false
  if (!response.ok) throw new Error(`The storage answered ${response.status} when asked about ${key}`)
  // A half-sent file is sent again.
  return Number(response.headers.get('content-length')) === size
}

/** A larger file goes in parts of this size: one request holds at most 5 GB, and a broken line costs one part. */
export const PART_BYTES = 64 * 1024 ** 2

async function send(
  bucket: Bucket,
  method: string,
  key: string,
  query: Record<string, string> = {},
  body?: string | { file: string; start: number; size: number },
): Promise<Response> {
  const size = typeof body === 'object' ? body.size : Buffer.byteLength(body ?? '')
  const request = signed(
    bucket,
    method,
    key,
    body === undefined ? {} : { 'content-length': String(size) },
    new Date(),
    query,
  )
  const response = await fetch(request.url, {
    method,
    headers: request.headers,
    body:
      typeof body === 'object'
        ? // `end` counts the last byte, so an empty file needs the whole stream rather than an end before its start.
          (Readable.toWeb(
            createReadStream(body.file, size ? { start: body.start, end: body.start + size - 1 } : undefined),
          ) as ReadableStream)
        : body,
    // Node asks for this when the body is a stream.
    duplex: 'half',
  } as RequestInit)
  if (!response.ok) {
    throw new Error(`The storage answered ${response.status}: ${(await response.text()).slice(0, 150)}`)
  }
  return response
}

async function put(
  bucket: Bucket,
  key: string,
  file: string,
  size: number,
  partBytes: number,
): Promise<void> {
  if (size <= partBytes) {
    await send(bucket, 'PUT', key, {}, { file, start: 0, size })
    return
  }
  const begun = await (await send(bucket, 'POST', key, { uploads: '' })).text()
  const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(begun)?.[1]
  if (!uploadId) throw new Error(`The storage did not start the upload of ${key}`)
  try {
    const parts: string[] = []
    for (let start = 0, number = 1; start < size; start += partBytes, number += 1) {
      const part = { file, start, size: Math.min(partBytes, size - start) }
      const answer = await send(bucket, 'PUT', key, { partNumber: String(number), uploadId }, part)
      parts.push(
        `<Part><PartNumber>${number}</PartNumber><ETag>${answer.headers.get('etag') ?? ''}</ETag></Part>`,
      )
    }
    const list = `<CompleteMultipartUpload>${parts.join('')}</CompleteMultipartUpload>`
    const done = await (await send(bucket, 'POST', key, { uploadId }, list)).text()
    // S3 can answer 200 and then say in the body that it failed.
    if (done.includes('<Error>')) throw new Error(`The storage could not put ${key} together`)
  } catch (error) {
    // What was sent of it would otherwise be stored, and paid for, unseen.
    await send(bucket, 'DELETE', key, { uploadId }).catch(() => {})
    throw error
  }
}

/** The dumps and the encrypted copies of stored files, as nightly.sh leaves them. */
export function backupFiles(folder: string): string[] {
  if (!existsSync(folder)) return []
  const dumps = readdirSync(folder).filter((n) => /^mubinflow-.*\.dump$/.test(n))
  const files = path.join(folder, 'files')
  const stored = existsSync(files)
    ? readdirSync(files, { recursive: true, encoding: 'utf8' })
        .filter((n) => n.endsWith('.enc'))
        .map((n) => `files/${n.split(path.sep).join('/')}`)
    : []
  return [...stored, ...dumps].sort()
}

/** Sends what is not there yet: stored files first, so that no dump speaks of a file that is missing. */
export async function ship(
  bucket: Bucket,
  folder: string,
  partBytes = PART_BYTES,
): Promise<{ sent: number; newest: string | null }> {
  let sent = 0
  const names = backupFiles(folder).sort(
    (a, b) => Number(!a.startsWith('files/')) - Number(!b.startsWith('files/')),
  )
  for (const name of names) {
    const file = path.join(folder, name)
    const size = statSync(file).size
    if (await there(bucket, name, size)) continue
    await put(bucket, name, file, size, partBytes)
    sent += 1
  }
  return { sent, newest: names.filter((n) => !n.startsWith('files/')).at(-1) ?? null }
}

/** Every backup file in the bucket, under the same names as in the backup folder, with its size. */
async function listed(bucket: Bucket): Promise<Map<string, number>> {
  const found = new Map<string, number>()
  let after: string | undefined
  do {
    const answer = await send({ ...bucket, prefix: '' }, 'GET', '', {
      'list-type': '2',
      prefix: bucket.prefix,
      ...(after ? { 'continuation-token': after } : {}),
    })
    const xml = (await answer.text()).replace(/&amp;/g, '&')
    for (const [, item = ''] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const name = /<Key>([^<]*)<\/Key>/.exec(item)?.[1]?.slice(bucket.prefix.length) ?? ''
      // Only names this program writes: nothing from the storage chooses another place on this disk.
      if (/^(mubinflow-[\w-]+\.dump|files\/[\w/-]+\.enc)$/.test(name)) {
        found.set(name, Number(/<Size>(\d+)<\/Size>/.exec(item)?.[1]))
      }
    }
    after = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1]
  } while (after)
  return found
}

/** Brings back what restore.sh needs: every stored file and the newest dump. Returns that dump's name. */
export async function fetchBack(bucket: Bucket, folder: string): Promise<string | null> {
  const there = await listed(bucket)
  const dumps = [...there.keys()].filter((n) => !n.startsWith('files/')).sort()
  const newest = dumps.at(-1) ?? null
  for (const [name, size] of there) {
    if (!name.startsWith('files/') && name !== newest) continue
    const file = path.join(folder, name)
    if (existsSync(file) && statSync(file).size === size) continue
    mkdirSync(path.dirname(file), { recursive: true })
    const answer = await send(bucket, 'GET', name)
    await pipeline(Readable.fromWeb(answer.body as never), createWriteStream(`${file}.partial`))
    // A file that arrived cut short never takes the place of a backup.
    if (statSync(`${file}.partial`).size !== size) throw new Error(`${name} arrived incomplete`)
    renameSync(`${file}.partial`, file)
  }
  return newest
}

export function bucketFrom(env: Record<string, string | undefined>): Bucket {
  const need = (name: string) => {
    const value = env[name]
    if (!value) throw new Error(`Set ${name}`)
    return value
  }
  return {
    endpoint: need('MF_S3_ENDPOINT'),
    region: need('MF_S3_REGION'),
    name: need('MF_S3_BUCKET'),
    accessKey: need('MF_S3_ACCESS_KEY'),
    secretKey: need('MF_S3_SECRET_KEY'),
    prefix: env.MF_S3_PREFIX ?? '',
  }
}

async function main(): Promise<void> {
  const bucket = bucketFrom(process.env)
  const folder = process.env.MF_BACKUP_FOLDER ?? '/backups'
  const status = process.env.MF_STATUS_DIR ?? path.join(folder, 'status')
  if (process.argv[2] === 'fetch') {
    const newest = await fetchBack(bucket, folder)
    if (!newest) throw new Error('There is no backup in the bucket')
    process.stdout.write(`${newest}\n`)
    return
  }
  const once = process.argv[2] === 'once'
  let told: string | null = null
  for (;;) {
    try {
      const { sent, newest } = await ship(bucket, folder)
      // Said once for each new backup, not every quarter of an hour.
      if (newest && newest !== told) {
        writeStatus(status, 'copy', true, newest)
        told = newest
      }
      process.stdout.write(`${new Date().toISOString()} sent ${sent} file(s)\n`)
    } catch (error) {
      writeStatus(status, 'copy', false, (error as Error).message)
      process.stderr.write(`${(error as Error).message}\n`)
      if (once) process.exit(1)
    }
    if (once) return
    await new Promise((resolve) => setTimeout(resolve, 15 * 60_000))
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
