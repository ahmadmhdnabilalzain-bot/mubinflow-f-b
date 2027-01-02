import { identityApi } from '@mubinflow/contracts'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type Database, withSystem } from '../src/platform/db.ts'
import { createTwoServers } from './two-servers.ts'

/** The two-server tests read their figures after `settled()`, so it must not answer while work is still queued. */

let servers: Awaited<ReturnType<typeof createTwoServers>>

beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
})
afterAll(() => servers.close())

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Starts `settled()`, says whether it answered while something was still held back, then lets go and waits for it. */
async function answersWhile(letGo: () => unknown): Promise<boolean> {
  let answered = false
  const waiting = servers.settled().then(() => {
    answered = true
  })
  await pause(700)
  const early = answered
  await letGo()
  await waiting
  return early
}

async function queue(db: Database): Promise<void> {
  await withSystem(db, async (tx) => {
    const eventId = crypto.randomUUID()
    await sql`insert into platform.event (id, company_id, branch_id, type, payload, occurred_at)
      values (${eventId}, ${servers.company.companyId}, null, 'test.queued', '{}', now())`.execute(tx)
    await sql`insert into platform.event_delivery (company_id, event_id, handler, next_attempt_at)
      values (${servers.company.companyId}, ${eventId}, 'test.queued', '2000-01-01')`.execute(tx)
  })
}

describe('settled', () => {
  it.each(['venue', 'cloud'] as const)('waits for an event still queued on the %s', async (side) => {
    await servers.settled()
    const { app } = servers[side]
    // Without its worker a queued event stays queued, as behind a long line of others.
    await app.worker.stop()
    await queue(app.services.db)
    const early = await answersWhile(() =>
      withSystem(app.services.db, (tx) =>
        sql`update platform.event_delivery set status = 'done' where handler = 'test.queued'`.execute(tx),
      ),
    )
    app.worker.start()
    expect(early).toBe(false)
  })

  it('waits until the venue has what changed in the cloud', async () => {
    await servers.settled()
    let letGo = () => {}
    const release = new Promise<void>((resolve) => {
      letGo = resolve
    })
    let taken = () => {}
    const holding = new Promise<void>((resolve) => {
      taken = resolve
    })
    // The venue cannot store what it fetches while its note of how far it is stays locked.
    const held = withSystem(servers.venue.app.services.db, async (tx) => {
      await sql`select id from platform.sync_peer where kind = 'cloud' for no key update`.execute(tx)
      taken()
      await release
    })
    await holding
    await servers.company.owner.call(identityApi.createBranch, {
      body: { name: 'New branch', emirate: 'DXB', venueTypes: ['cafe'] },
    })
    const early = await answersWhile(async () => {
      letGo()
      await held
    })
    expect(early).toBe(false)
  })
})
