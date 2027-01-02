import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { backupNow, backupsIn, copyAway, drill, restore, testRestore } from './backup.ts'
import { putBack, setup } from './cli.ts'
import { decryptFile, encryptFile } from './copy.ts'
import { query, startCluster, stopCluster } from './database.ts'
import { folders, loadSettings, type Settings } from './settings.ts'
import { readStatus } from './status.ts'
import { type Supervisor, startSupervisor } from './supervisor.ts'
import { computer, REPOSITORY, workFolder } from './test-support.ts'
import { currentRelease, stage } from './update.ts'

/**
 * A whole venue computer, for real: its own PostgreSQL made by initdb, the app as it is shipped, the front door, the
 * nightly round, a new version that works, one that does not, and another computer that takes over from the copy.
 */
const work = workFolder()
const usb = path.join(work.path, 'usb')
let settings: Settings
let supervisor: Supervisor
const url = () => `http://127.0.0.1:${settings.httpPort}/api`

const status = (kind: string) => readStatus(folders(settings.home).status).filter((l) => l.kind === kind)

async function call<T>(at: string, body?: unknown, token?: string): Promise<T> {
  const response = await fetch(`${url()}${at}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  if (!response.ok) throw new Error(`${at}: ${response.status} ${await response.text()}`)
  return (await response.json()) as T
}
const owner = { email: 'owner@example.com', password: 'correct horse battery' }
const signIn = async () => (await call<{ token: string }>('/identity/login', owner)).token

const healthy = async () => {
  for (let i = 0; i < 300; i++) {
    if (
      await call('/health')
        .then(() => true)
        .catch(() => false)
    )
      return
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  throw new Error('The app does not answer')
}

/** A release beside the shipped one: the same program under another version name. */
function release(name: string): string {
  const directory = path.join(work.path, 'versions', name)
  mkdirSync(directory, { recursive: true })
  for (const part of ['apps', 'packages', 'node_modules', 'scripts', 'package.json']) {
    symlinkSync(path.join(REPOSITORY, part), path.join(directory, part))
  }
  return directory
}

/** A version that changes the database and then cannot start. */
function brokenRelease(name: string): string {
  const source = path.join(work.path, 'versions', name, 'apps', 'api', 'src')
  mkdirSync(source, { recursive: true })
  const pg = path.join(REPOSITORY, 'apps', 'api', 'node_modules', 'pg', 'lib', 'index.js')
  writeFileSync(path.join(work.path, 'versions', name, 'package.json'), '{"type":"module"}')
  writeFileSync(
    path.join(source, 'cli.ts'),
    `import pg from ${JSON.stringify(pg)}
if (process.argv[2] === 'busy') console.log('{"openShifts":0}')
else {
  const client = new pg.Client({ connectionString: process.env.MF_ADMIN_DATABASE_URL })
  await client.connect()
  await client.query('create table public.half_done (id int)')
  await client.end()
}
`,
  )
  writeFileSync(path.join(source, 'main.ts'), 'process.exit(1)\n')
  return path.join(work.path, 'versions', name)
}

beforeAll(async () => {
  mkdirSync(usb)
  const first = await computer(work.path, 'first')
  const installed = await setup({
    home: first.home,
    release: REPOSITORY,
    address: 'http://127.0.0.1',
    copyDir: usb,
    overrides: first.overrides,
  })
  settings = installed.settings
  supervisor = await startSupervisor(settings, { certificate: null })
  await healthy()
}, 120_000)

afterAll(async () => {
  await supervisor?.stop().catch(() => undefined)
  work.remove()
})

describe('a computer in a venue', () => {
  it('keeps its secrets to itself and answers at its front door', async () => {
    const written = readFileSync(folders(settings.home).settings, 'utf8')
    expect(written).toContain(`MF_SECRET_KEY=${settings.secretKey}`)
    expect(loadSettings(settings.home)).toEqual(settings)
    await call('/identity/sign-up', {
      companyName: 'Palm',
      ownerName: 'Noura',
      ...owner,
      language: 'en',
      branch: { name: 'Marina', emirate: 'DXB', venueTypes: ['restaurant'] },
    })
    expect(await signIn()).toBeTruthy()
  }, 60_000)

  it('is also the printing computer, connected without anybody typing a code', async () => {
    await supervisor.tick()
    const branches = await call<{ branches: { id: string }[] }>('/identity/me', undefined, await signIn())
    let online = false
    for (let i = 0; i < 100 && !online; i++) {
      const token = await signIn()
      const hardware = (await fetch(`${url()}/devices/hardware`, {
        headers: { authorization: `Bearer ${token}`, 'x-branch-id': branches.branches[0]?.id ?? '' },
      }).then((r) => r.json())) as { bridges: { online: boolean }[] }
      online = hardware.bridges[0]?.online === true
      if (!online) await new Promise((resolve) => setTimeout(resolve, 200))
    }
    expect(online).toBe(true)
    const bridges = await query(
      settings,
      "select name from identity.device where kind = 'bridge' and paired_at is not null",
    )
    expect(bridges).toBe('This computer')
    // Disconnected by the owner, it is not connected again by itself.
    await query(settings, "update identity.device set revoked_at = now() where kind = 'bridge'")
    await supervisor.tick()
    expect(await query(settings, "select count(*) from identity.device where kind = 'bridge'")).toBe('1')
    await query(settings, "update identity.device set revoked_at = null where kind = 'bridge'")
  }, 60_000)

  it('makes the nightly backup, tries it, copies it away encrypted, and the app shows it', async () => {
    await supervisor.tick()
    const [name = ''] = backupsIn(folders(settings.home).backups)
    expect(status('backup').at(-1)).toMatchObject({ ok: true, detail: name })
    expect(status('restore_test').at(-1)).toMatchObject({ ok: true })
    expect(status('copy').at(-1)).toMatchObject({ ok: true })
    // The first night also has the month's drill: every total of the restored copy is what it was.
    expect(status('drill').at(-1)).toMatchObject({ ok: true })
    const report = readFileSync(
      path.join(folders(settings.home).backups, 'drills', status('drill').at(-1)?.detail ?? ''),
      'utf8',
    )
    expect(report).toContain('rows.identity.company')
    expect(report).toMatch(/^PASSED$/m)
    const copy = readFileSync(path.join(usb, 'mubinflow-copy', `${name}.enc`))
    expect(copy.subarray(0, 8).toString()).toBe('Salted__')
    expect(copy.includes('owner@example.com')).toBe(false)
    // On the computer itself too: the dump and every stored file.
    const here = folders(settings.home).backups
    expect(readFileSync(path.join(here, name)).subarray(0, 8).toString()).toBe('Salted__')
    const health = await call<{ checks: { key: string; level: string }[] }>(
      '/upkeep/health',
      undefined,
      await signIn(),
    )
    for (const key of ['backup', 'restore_test', 'copy', 'database', 'disk', 'clock']) {
      expect(health.checks.find((c) => c.key === key)).toMatchObject({ level: 'ok' })
    }
    // A figure that differs from what was written down fails the drill, which says which.
    const noted = path.join(folders(settings.home).backups, `${name}.totals`)
    const open = path.join(work.path, 'totals.txt')
    await decryptFile(noted, open, settings.secretKey)
    const kept2 = readFileSync(noted)
    writeFileSync(
      open,
      readFileSync(open, 'utf8').replace('rows.identity.company|1', 'rows.identity.company|2'),
    )
    await encryptFile(open, noted, settings.secretKey)
    const forged = await drill(settings, name)
    expect(forged.passed).toBe(false)
    expect(forged.report).toMatch(/rows\.identity\.company .* DIFFERS/)
    writeFileSync(noted, kept2)
    expect((await drill(settings)).passed).toBe(true)
    // It is not made again the same day.
    await supervisor.tick()
    expect(backupsIn(folders(settings.home).backups)).toHaveLength(1)

    // A stored file is kept encrypted too, and comes back readable from the copy of one.
    const kept = path.join(folders(settings.home).data, 'files')
    mkdirSync(kept, { recursive: true })
    writeFileSync(path.join(kept, 'a-stored-document'), 'a passport scan')
    await backupNow(settings, new Date(Date.now() + 1_000))
    const stored = readdirSync(path.join(here, 'files'), { recursive: true, withFileTypes: true })
    expect(stored.filter((e) => e.isFile()).map((e) => e.name)).toEqual(['a-stored-document.enc'])
    expect(readFileSync(path.join(here, 'files', 'a-stored-document.enc')).includes('passport')).toBe(false)
  }, 60_000)

  it('says so when a backup cannot be made or put back', async () => {
    await expect(backupNow({ ...settings, adminPassword: 'wrong' })).rejects.toThrow()
    expect(status('backup').at(-1)?.ok).toBe(false)
    const [name = ''] = backupsIn(folders(settings.home).backups)
    const broken = name.replace(/\d{6}-(?=[0-9a-f]{12})/, '999999-')
    writeFileSync(path.join(folders(settings.home).backups, broken), 'not a backup')
    expect(await testRestore(settings, broken)).toBe(false)
    expect(status('restore_test').at(-1)?.ok).toBe(false)
  }, 60_000)

  it('says so when the USB drive is not there, rather than writing to its own disk', async () => {
    const [name = ''] = backupsIn(folders(settings.home).backups)
    const gone = path.join(work.path, 'unplugged')
    expect(await copyAway({ ...settings, copyDir: gone }, name)).toBe(false)
    expect(existsSync(gone)).toBe(false)
    expect(status('copy').at(-1)).toMatchObject({ ok: false })
  })

  it('puts in no new version while a till has an open shift', async () => {
    const token = await signIn()
    const me = await call<{ branches: { id: string }[] }>('/identity/me', undefined, token)
    const branch = me.branches[0]?.id ?? ''
    const shift = await fetch(`${url()}/payments/shifts`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
        'x-branch-id': branch,
      },
      body: JSON.stringify({ drawer: 'Front', floatFils: 0 }),
    })
    expect(shift.status).toBe(200)
    stage(settings, release('2.0.0'))
    const night = new Date()
    night.setHours(5, 30, 0, 0)
    expect(await supervisor.tick(night)).toBe('waiting')
    expect(currentRelease(settings)).toBe(REPOSITORY)
    await query(settings, "update payments.shift set status = 'closed', closed_at = now()")
  }, 60_000)

  it('waits for the night, then puts the new version in', async () => {
    const noon = new Date()
    noon.setHours(12, 0, 0, 0)
    expect(await supervisor.tick(noon)).toBe('waiting')
    const night = new Date()
    night.setHours(5, 30, 0, 0)
    expect(await supervisor.tick(night)).toBe('installed')
    expect(currentRelease(settings)).toContain('2.0.0')
    await healthy()
    expect(await signIn()).toBeTruthy()
    expect(status('update').at(-1)).toMatchObject({ ok: true, detail: 'installed:2.0.0' })
  }, 120_000)

  it('goes back to the version before, database and all, when the new one does not start', async () => {
    // Also on a server that follows a cloud, where putting an old backup back by hand is refused.
    await query(
      settings,
      "insert into platform.sync_peer (id, company_id, kind, name, state) select gen_random_uuid(), id, 'cloud', 'Cloud', 'live' from identity.company",
    )
    stage(settings, brokenRelease('3.0.0'))
    const night = new Date()
    night.setHours(5, 30, 0, 0)
    expect(await supervisor.tick(night)).toBe('taken_back')
    expect(currentRelease(settings)).toContain('2.0.0')
    await healthy()
    expect(await signIn()).toBeTruthy()
    expect(await query(settings, "select to_regclass('public.half_done')")).toBe('')
    expect(status('update').at(-1)).toMatchObject({ ok: false, detail: 'taken_back:3.0.0' })
    // The broken one is not tried again.
    expect(await supervisor.tick(night)).toBe('nothing')
    await query(settings, 'delete from platform.sync_peer')
  }, 120_000)

  it('is replaced by another computer from the USB drive and the recovery key', async () => {
    await supervisor.stop()
    const second = await computer(work.path, 'second')
    const { settings: fresh } = await setup({
      home: second.home,
      release: REPOSITORY,
      address: 'http://127.0.0.1',
      restoreFrom: usb,
      key: settings.secretKey,
      overrides: second.overrides,
    })
    settings = fresh
    supervisor = await startSupervisor(settings, { certificate: null })
    await healthy()
    expect(await signIn()).toBeTruthy()
    await startCluster(settings)
    expect(
      await query(settings, 'select datlocprovider from pg_database where datname = current_database()'),
    ).toBe('i')
    // Invoices go on with a new series: sales after the copy may have used the next numbers.
    expect(
      await query(settings, "select count(*) from platform.audit where action = 'sync.backup_restored'"),
    ).toBe('1')
  }, 120_000)

  it('refuses a copy without the right key, and a backup of another installation', async () => {
    const third = await computer(work.path, 'third')
    await expect(
      setup({
        home: third.home,
        release: REPOSITORY,
        restoreFrom: usb,
        key: 'a'.repeat(64),
        overrides: third.overrides,
      }),
    ).rejects.toThrow('No copy with this recovery key')
    const other = path.join(folders(settings.home).backups, 'mubinflow-2027-01-01-000000-ffffffffffff.dump')
    appendFileSync(other, 'x')
    await expect(restore(settings, path.basename(other))).rejects.toThrow('another installation')
  }, 60_000)

  it('refuses to put an old backup over a server that works together with the cloud', async () => {
    await query(
      settings,
      "insert into platform.sync_peer (id, company_id, kind, name, state) select gen_random_uuid(), id, 'cloud', 'Cloud', 'live' from identity.company",
    )
    const name = await backupNow(settings)
    await expect(putBack(settings, currentRelease(settings), name)).rejects.toThrow(
      'works together with the cloud',
    )
    await query(settings, 'delete from platform.sync_peer')
    await stopCluster(settings)
  }, 60_000)
})
