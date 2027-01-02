import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { customersApi, devicesApi, identityApi, supportAccessApi, upkeepApi } from '@mubinflow/contracts'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { seedApp } from '../../../test/channels-fixture.ts'
import { Client } from '../../../test/harness.ts'
import { operatorOwner, staffWith } from '../../../test/operator-fixture.ts'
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

describe('support asking a venue with its own server', () => {
  it('asks in the cloud, and is answered and carried out on the venue’s server', async () => {
    const { cloud, venue, company } = servers
    // The line was pulled out above.
    servers.cable.plugIn()
    await servers.settled()
    const seller = await operatorOwner(cloud)
    const support = await staffWith(cloud, seller, 'support')
    await company.owner.call(supportAccessApi.allowSupport, { body: { hours: 8 } })
    const printer = await company.owner.call(devicesApi.addPeripheral, {
      body: { kind: 'printer', name: 'Grill', connection: 'test' },
    })
    const session = await support.call(customersApi.enterAccount, { params: { id: company.companyId } })
    const inside = new Client(cloud.app, { token: session.token, branchId: company.branchId })
    await until('the cloud to know the printer', async () =>
      (await inside.call(upkeepApi.helpTargets)).targets.some((x) => x.id === printer.id),
    )
    await inside.call(upkeepApi.askHelp, { body: { kind: 'test_print', targetId: printer.id } })

    const login = await venue.anonymous().call(identityApi.login, {
      body: { email: 'owner1@example.com', password: 'correct horse battery' },
    })
    if (login.next !== 'done') throw new Error('Sign-in did not finish')
    const atVenue = new Client(venue.app, { token: login.token, branchId: company.branchId })
    const pending = () => atVenue.call(upkeepApi.pendingHelp)
    await until('the venue to be asked', async () => (await pending()).length === 1)
    const [asked] = await pending()
    await atVenue.call(upkeepApi.answerHelp, { params: { id: asked?.id ?? '' }, body: { allow: true } })
    const pages = await atVenue.call(devicesApi.jobs, { query: { show: 'recent' } })
    expect(pages.map((p) => p.title)).toContain('Grill')
  })
})

describe('the restore drills of a venue, seen from the seller’s console', () => {
  it('show in the seller’s console when a venue’s backup last passed a restore drill', async () => {
    const { cloud, venue, company } = servers
    servers.cable.plugIn()
    const good = venue.clock.now().toISOString()
    appendFileSync(
      path.join(directory, 'status.jsonl'),
      `${JSON.stringify({ id: crypto.randomUUID(), kind: 'drill', ok: true, at: good })}\n`,
    )
    await venue.as(company, watch)
    const seller = await operatorOwner(cloud, 'drills@seller.example.com')
    await until('the drill to arrive', async () =>
      (await seller.call(customersApi.restoreDrills)).venues.some((v) => v.lastGoodAt !== null),
    )
    const drills = await seller.call(customersApi.restoreDrills)
    expect(drills.venues).toMatchObject([{ lastGoodAt: good, failing: false }])
    // This cloud has no status folder in the test: somebody else looks after it.
    expect(drills.cloud).toBeNull()
  })
})
