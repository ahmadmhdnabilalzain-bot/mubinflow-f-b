import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { identityApi, type RunKind, statusApi, upkeepApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTestApp, type TestApp, type TestCompany } from '../../../test/harness.ts'
import { beat } from './application/uptime.ts'
import { watch } from './application/watch.ts'
import { drillCheck } from './domain/checks.ts'

const directory = mkdtempSync(path.join(tmpdir(), 'mf-status-'))
let t: TestApp
let company: TestCompany

const report = (kind: RunKind, ok: boolean, detail = '', id: string = crypto.randomUUID()) =>
  appendFileSync(
    path.join(directory, 'status.jsonl'),
    `${JSON.stringify({ id, kind, ok, at: t.clock.now().toISOString(), detail })}\n`,
  )
const alerts = async () =>
  (await company.owner.call(identityApi.listNotifications, { query: {} })).items
    .filter((n) => n.kind.startsWith('upkeep.'))
    .map((n) => n.kind)
    .sort()
const look = async () => {
  await t.as(company, watch)
  return (await company.owner.call(upkeepApi.health)).checks
}
const levelOf = async (key: string) => (await look()).find((c) => c.key === key)

beforeAll(async () => {
  t = await createTestApp({ nodeKind: 'venue', statusDir: directory })
  company = await t.company()
})
afterAll(async () => {
  await t.close()
  rmSync(directory, { recursive: true, force: true })
})

describe('the health of a venue server', () => {
  it('gives a new server a night before it says that no backup was made', async () => {
    expect(await levelOf('backup')).toMatchObject({ level: 'bad', code: 'never' })
    expect(await alerts()).toEqual([])
    t.clock.advance({ hours: 26 })
    await look()
    expect(await alerts()).toEqual(['upkeep.backup_old'])
  })

  it('is content once a backup and its test went through', async () => {
    report('backup', true, 'mubinflow-1.dump')
    report('restore_test', true)
    expect(await levelOf('backup')).toMatchObject({ level: 'ok' })
    expect(await levelOf('restore_test')).toMatchObject({ level: 'ok' })
    expect(await levelOf('cloud')).toMatchObject({ level: 'off', code: 'alone' })
    expect(await levelOf('database')).toMatchObject({ level: 'ok' })
    expect(await levelOf('disk')).toBeDefined()
  })

  it('shows the monthly restore drill, and raises the alarm when one finds a difference', async () => {
    expect(await levelOf('drill')).toMatchObject({ level: 'warn', code: 'never' })
    report('drill', true, 'drill-1.txt')
    expect(await levelOf('drill')).toMatchObject({ level: 'ok', code: 'passed' })
    t.clock.advance({ minutes: 1 })
    report('drill', false, 'FAILED: 1 differences')
    expect(await levelOf('drill')).toMatchObject({ level: 'bad', code: 'failed' })
    expect(await alerts()).toContain('upkeep.restore_failed')
    t.clock.advance({ minutes: 1 })
    report('drill', true, 'drill-2.txt')
    expect(await levelOf('drill')).toMatchObject({ level: 'ok' })
    const at = '2027-01-01T00:00:00.000Z'
    const passed = { last: { ok: true, at, detail: '', sizeBytes: null }, lastOkAt: at }
    expect(drillCheck(passed, new Date('2027-02-10T00:00:00Z'))).toMatchObject({ level: 'warn', code: 'old' })
  })

  it('says on the public status page whether backups are in order', async () => {
    const backups = async () =>
      (await t.anonymous().call(statusApi.status)).checks.find((c) => c.name === 'backups')
    report('backup', true, 'mubinflow-3.dump')
    expect(await backups()).toEqual({ name: 'backups', ok: true })
    t.clock.advance({ minutes: 1 })
    report('drill', false, 'FAILED: 1 differences')
    expect(await backups()).toEqual({ name: 'backups', ok: false })
    t.clock.advance({ minutes: 1 })
    report('drill', true, 'drill-3.txt')
    expect(await backups()).toEqual({ name: 'backups', ok: true })
  })

  it('tells the owner once a day about a failure, however often it looks', async () => {
    t.clock.advance({ hours: 20 })
    const id = crypto.randomUUID()
    report('backup', false, 'disk_full', id)
    report('backup', false, 'disk_full', id)
    await look()
    await look()
    expect((await alerts()).filter((a) => a === 'upkeep.backup_failed')).toHaveLength(1)
    const runs = await t.as(company, (ctx) =>
      ctx.tx
        .selectFrom('upkeep.run')
        .select('id')
        .where('ok', '=', false)
        .where('kind', '=', 'backup')
        .execute(),
    )
    expect(runs).toHaveLength(1)
    t.clock.advance({ days: 1 })
    await look()
    expect((await alerts()).filter((a) => a === 'upkeep.backup_old')).toHaveLength(2)
  })

  it('takes no notice of a line that is broken or still being written', async () => {
    appendFileSync(path.join(directory, 'status.jsonl'), '{"id":"nonsense"}\n{"kind":"backup","o')
    await expect(look()).resolves.toBeDefined()
  })

  it('is only for who may see it, and each company sees its own', async () => {
    const waiter = await t.person(company, 'waiter')
    await expect(waiter.call(upkeepApi.health)).rejects.toMatchObject({ status: 403 })
    const other = { companyId: crypto.randomUUID() }
    const rows = await t.as(other, (ctx) => ctx.tx.selectFrom('upkeep.run').select('id').execute())
    expect(rows).toEqual([])
  })
})

describe('remote help', () => {
  it('measures uptime from what the server noted, not from anything typed', async () => {
    const { services } = t.app
    for (let minute = 0; minute < 90; minute++) {
      // The server was off for half an hour in the middle.
      if (minute < 30 || minute >= 60) await beat(services)
      t.clock.advance({ minutes: 1 })
    }
    const seen = await t.anonymous().call(upkeepApi.uptime, {})
    expect(seen).toMatchObject({ downMinutes: 30, percent: 66.66 })
  })

  it('makes a file for support that names nobody', async () => {
    // An earlier test leaves a line half written.
    appendFileSync(path.join(directory, 'status.jsonl'), '\n')
    report('backup', false, 'No space in /home/sara.k/backups, write to sara@example.com or 0501234567')
    const bundle = await company.owner.call(upkeepApi.supportBundle, {})
    expect(bundle.server.kind).toBe('venue')
    expect(bundle.checks.map((c) => c.key)).toContain('database')
    expect(bundle.runs.map((r) => r.detail)).toContain(
      'No space in /home/<user>/backups, write to <email> or <number>',
    )
    const me = await company.owner.call(identityApi.me)
    expect(JSON.stringify(bundle)).not.toContain(me.user.name === 'Owner' ? 'owner1@' : me.user.name)
    expect(bundle.sections.hardware).toBeDefined()
  })
})
