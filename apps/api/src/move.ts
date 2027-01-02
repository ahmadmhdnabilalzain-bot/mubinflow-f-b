import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { open, rm, stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'
import type { SyncChange } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { buildApp } from './app.ts'
import { openShiftCount } from './modules/payments/index.ts'
import { readCompany, writeCompany } from './modules/sync/index.ts'
import { SYSTEM_ACTOR } from './platform/actor.ts'
import { companyKey, storeCompanyKey } from './platform/company-key.ts'
import type { Config } from './platform/config.ts'
import { withSystem } from './platform/db.ts'
import { runAs } from './platform/http.ts'
import { readMigrations } from './platform/migrate.ts'
import { followsCloud } from './platform/responsibility.ts'
import type { Clock, Services } from './platform/services.ts'

/**
 * A venue that ran on its own moves to a cloud: `move-out` on its server writes everything it has into one encrypted
 * file, `move-in` on the cloud reads it. The file holds all of the company's records, so it opens only with the
 * password printed when it was written.
 */
const MAGIC = Buffer.from('MFMOVE1\n')
const SALT = 16
const IV = 12
const TAG = 16

interface Header {
  migrations: number
  nodeId: string
  companyId: string
  companyName: string
  companyKey: string
}
type Line = { header: Header } | { rows: SyncChange[] } | { file: string; data: string } | { end: true }

export interface Moved {
  company: string
  rows: number
  files: number
}

const keyFrom = (password: string, salt: Buffer) =>
  scryptSync(password, salt, 32, { N: 2 ** 15, maxmem: 2 ** 26 })

export async function moveOut(
  config: Config,
  file: string,
  options: { clock?: Clock } = {},
): Promise<Moved & { password: string; missingFiles: number }> {
  const app = await buildApp(config, options)
  try {
    const { services } = app
    const company = await onlyCompany(services)
    await refuseUnsettled(services, company.id)
    const password = randomBytes(18).toString('base64url')
    const salt = randomBytes(SALT)
    const iv = randomBytes(IV)
    const cipher = createCipheriv('aes-256-gcm', keyFrom(password, salt), iv)
    const moved = { company: company.name, rows: 0, files: 0 }
    let missingFiles = 0

    async function* lines(): AsyncGenerator<Line> {
      // One picture of the database, however long the reading takes.
      const pages: SyncChange[][] = []
      const header = await services.db
        .transaction()
        .setIsolationLevel('repeatable read')
        .execute(async (tx) => {
          await sql`select set_config('app.company_id', ${company.id}, true)`.execute(tx)
          for await (const page of readCompany(tx)) pages.push(page)
          return {
            migrations: readMigrations().length,
            nodeId: services.nodeId,
            companyId: company.id,
            companyName: company.name,
            companyKey: (await companyKey(tx, services, company.id)).toString('base64url'),
          }
        })
      yield { header }
      for (const rows of pages) {
        moved.rows += rows.length
        yield { rows }
      }
      for (const row of pages.flat().filter((r) => r.table === 'platform.file')) {
        if (!(await services.files.has(row.id))) {
          missingFiles += 1
          continue
        }
        moved.files += 1
        yield { file: row.id, data: (await services.files.read(row.id)).toString('base64') }
      }
      yield { end: true }
    }

    const out = createWriteStream(file, { flags: 'wx', mode: 0o600 })
    try {
      out.write(Buffer.concat([MAGIC, salt, iv]))
      await pipeline(
        Readable.from(
          (async function* () {
            for await (const line of lines()) yield `${JSON.stringify(line)}\n`
          })(),
        ),
        createGzip(),
        cipher,
        new Transform({
          transform: (chunk, _, done) => done(null, chunk),
          flush(done) {
            done(null, cipher.getAuthTag())
          },
        }),
        out,
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') await rm(file, { force: true })
      throw error
    }
    return { ...moved, password, missingFiles }
  } finally {
    await app.close()
  }
}

export async function moveIn(
  config: Config,
  file: string,
  password: string,
  options: { clock?: Clock } = {},
): Promise<Moved> {
  if (config.nodeKind !== 'cloud') throw new Error('Run this on the cloud server, not on a venue server')
  const app = await buildApp(config, options)
  try {
    const { services } = app
    const lines = await readFileLines(file, password)
    const first = await lines.next()
    if (first.done || !('header' in first.value)) throw new Error('This is not a file of a move')
    const { header } = first.value
    if (header.migrations > readMigrations().length) {
      throw new Error('Update this server first: the file comes from a newer version')
    }
    const here = await withSystem(services.db, (tx) =>
      tx.selectFrom('identity.company').select('id').where('id', '=', header.companyId).executeTakeFirst(),
    )
    if (here) throw new Error(`${header.companyName} is already on this server. Nothing was moved.`)

    const moved = { company: header.companyName, rows: 0, files: 0 }
    await runAs(services, { companyId: header.companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
      await storeCompanyKey(ctx.tx, services, ctx.companyId, Buffer.from(header.companyKey, 'base64url'))
      let ended = false
      async function* pages(): AsyncGenerator<SyncChange[]> {
        for await (const line of { [Symbol.asyncIterator]: () => lines }) {
          if ('rows' in line) yield line.rows
          else if ('file' in line) {
            await services.files.write(line.file, Buffer.from(line.data, 'base64'))
            moved.files += 1
          } else if ('end' in line) ended = true
        }
      }
      moved.rows = await writeCompany(ctx, header.nodeId, pages())
      if (!ended) throw new Error('The file is cut short. Nothing was moved.')
      await ctx.audit('sync.company_moved_in', { details: { rows: moved.rows, files: moved.files } })
    })
    return moved
  } finally {
    await app.close()
  }
}

async function readFileLines(file: string, password: string): Promise<AsyncGenerator<Line>> {
  const size = (await stat(file)).size
  const start = MAGIC.length + SALT + IV
  const handle = await open(file)
  const head = Buffer.alloc(start)
  const tag = Buffer.alloc(TAG)
  try {
    await handle.read(head, 0, start, 0)
    await handle.read(tag, 0, TAG, Math.max(0, size - TAG))
  } finally {
    await handle.close()
  }
  if (size <= start + TAG || !head.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('This is not a file of a move')
  }
  const salt = head.subarray(MAGIC.length, MAGIC.length + SALT)
  const decipher = createDecipheriv('aes-256-gcm', keyFrom(password, salt), head.subarray(start - IV))
  decipher.setAuthTag(tag)
  const source = createReadStream(file, { start, end: size - TAG - 1 })
  // Checked to the end before a single record is looked at: a wrong password or a changed file stops here.
  await pipeline(source, decipher, new Transform({ transform: (_c, _e, done) => done() })).catch(() => {
    throw new Error('The password is wrong, or the file is damaged')
  })
  const again = createDecipheriv('aes-256-gcm', keyFrom(password, salt), head.subarray(start - IV))
  again.setAuthTag(tag)
  const plain = createReadStream(file, { start, end: size - TAG - 1 })
    .pipe(again)
    .pipe(createGunzip())
  return (async function* () {
    for await (const text of createInterface({ input: plain, crlfDelay: Number.POSITIVE_INFINITY })) {
      if (text) yield JSON.parse(text) as Line
    }
  })()
}

async function onlyCompany(services: Services): Promise<{ id: string; name: string }> {
  const companies = await withSystem(services.db, (tx) =>
    tx.selectFrom('identity.company').select(['id', 'name']).execute(),
  )
  const [company, second] = companies
  if (!company || second) throw new Error('A venue server that is moved holds exactly one company')
  return company
}

/** Not while money or work is on its way. */
async function refuseUnsettled(services: Services, companyId: string): Promise<void> {
  if (await followsCloud(services)) throw new Error('This server works with a cloud already')
  await runAs(services, { companyId, actor: SYSTEM_ACTOR }, async (ctx) => {
    if ((await openShiftCount(ctx)) > 0) throw new Error('Close every shift first')
    const pending = await ctx.tx
      .selectFrom('platform.eventDelivery')
      .select('id')
      .where('status', '=', 'pending')
      .limit(1)
      .executeTakeFirst()
    if (pending) throw new Error('The server is still working through the last sales. Try again in a minute.')
  })
}
