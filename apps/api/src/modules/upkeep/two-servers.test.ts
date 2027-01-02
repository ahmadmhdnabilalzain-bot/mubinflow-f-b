import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { identityApi, upkeepApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedApp } from '../../../test/channels-fixture.ts'
import { Client } from '../../../test/harness.ts'
import { createTwoServers, until } from '../../../test/two-servers.ts'
import { watch } from './application/watch.ts'

const directory = mkdtempSync(path.join(tmpdir(), 'mf-status-'))
let servers: Awaited<ReturnType<typeof createTwoServers>>

const report = (ok: boolean) =>
  appendFileSync(
    path.join(directory, 'status.jsonl'),
    `${JSON.stringify({ id: crypto.randomUUID(), kind: 'backup', ok, at: servers.venue.clock.now().toISOString() })}\n`,
  )
const cloudAlerts = async () =>
  (await servers.company.owner.call(identityApi.listNotifications, { query: {} })).items
    .map((n) => n.kind)
    .filter((kind) => kind.startsWith('upkeep.'))
const seenByCloud = async () => (await servers.company.owner.call(upkeepApi.health)).venues[0]
const backupOnCloud = async () => (await seenByCloud())?.checks.find((c) => c.key === 'backup')

beforeAll(async () => {
  servers = await createTwoServers({}, { venueStatusDir: directory })
  await servers.connect()
}, 40_000)
afterAll(async () => {
  await servers.close()
  rmSync(directory, { recursive: true, force: true })
})

describe('the backups of a venue, seen from the cloud', () => {
  it('arrive with the sync, and a failed one raises an alert in the cloud too', async () => {
    const { venue, company } = servers
    report(false)
    await venue.as(company, watch)
    await until('the cloud to know', async () => (await backupOnCloud())?.code === 'failed_always')
    await until('the alert', async () => (await cloudAlerts()).includes('upkeep.backup_failed'))
  })

  it('are missed by the cloud when a venue stays silent for more than a day', async () => {
    const { cloud, venue, company } = servers
    venue.clock.advance({ minutes: 1 })
    report(true)
    await venue.as(company, watch)
    await until('the good one', async () => (await backupOnCloud())?.code === 'done')
    await servers.unplug()
    cloud.clock.advance({ hours: 30 })
    await cloud.as(company, watch)
    expect(await cloudAlerts()).toContain('upkeep.venue_backup_old')
    expect(await backupOnCloud()).toMatchObject({ level: 'bad', code: 'old' })
  })

  it('shows on the venue its line to the cloud', async () => {
    const login = await servers.venue.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const owner = new Client(servers.venue.app, {
      token: login.token,
      companyId: servers.company.companyId,
      branchId: servers.company.branchId,
    })
    const health = await owner.call(upkeepApi.health)
    expect(health.isVenueServer).toBe(true)
    expect(health.checks.find((c) => c.key === 'cloud')).toMatchObject({ code: 'away' })

    // A delivery app that calls from outside cannot reach a venue without its line.
    await seedApp({ ...servers.company, owner }, { mode: 'test' })
    const again = await owner.call(upkeepApi.health)
    expect(again.checks.find((c) => c.key === 'delivery')).toMatchObject({ code: 'cannot_reach' })
    servers.cable.plugIn()
  })
})
