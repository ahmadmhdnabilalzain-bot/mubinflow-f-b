import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createTwoServers } from '../../../test/two-servers.ts'
import { type Database, type Tx, withSystem } from '../../platform/db.ts'
import { pull, push, tablesOf, type VenuePeer } from './application/serve-venue.ts'

/**
 * `lastSeenAt` says when the cloud last heard from a venue. The cloud uses it to tell whether the venue is cut off, for
 * example to turn away delivery orders. A request that has to wait for other work must not move it to the later moment.
 */

let servers: Awaited<ReturnType<typeof createTwoServers>>
let peer: VenuePeer
let position: number

beforeAll(async () => {
  servers = await createTwoServers()
  await servers.connect()
  await servers.settled()
  // No requests of the venue's own: the test makes them.
  await servers.unplug()
  const row = await onCloud((tx) =>
    tx.selectFrom('platform.syncPeer').selectAll().where('kind', '=', 'venue').executeTakeFirstOrThrow(),
  )
  const { id, companyId, branchId, nodeId, state, name, recoverId } = row
  if (!branchId || !nodeId || state === 'waiting') throw new Error('The venue is not connected')
  peer = { id, companyId, branchId, nodeId, state, name, recoverId }
  position = row.receivedPosition ?? 0
})
afterAll(() => servers.close())

const onCloud = <T>(work: (tx: Tx) => Promise<T>) => withSystem(servers.cloud.app.services.db, work)
const lastSeen = async () => {
  const row = await onCloud((tx) =>
    tx
      .selectFrom('platform.syncPeer')
      .select('lastSeenAt')
      .where('id', '=', peer.id)
      .executeTakeFirstOrThrow(),
  )
  return Date.parse(row.lastSeenAt ?? '')
}

/** Lets `request` arrive while `block` holds it up, moves the clock on two minutes, then lets it through. */
async function delayed(block: (tx: Tx) => Promise<unknown>, request: () => Promise<unknown>) {
  let letGo = () => {}
  const release = new Promise<void>((resolve) => {
    letGo = resolve
  })
  let taken = () => {}
  const holding = new Promise<void>((resolve) => {
    taken = resolve
  })
  const db: Database = servers.cloud.app.services.db
  const held = withSystem(db, async (tx) => {
    await block(tx)
    taken()
    await release
  })
  await holding
  const arrived = servers.cloud.clock.now().getTime()
  const answer = request()
  await new Promise((resolve) => setTimeout(resolve, 200))
  servers.cloud.clock.advance({ minutes: 2 })
  letGo()
  await Promise.all([held, answer])
  return arrived
}

describe('when the cloud heard from a venue', () => {
  it('is when its request for changes arrived, not when earlier writing had ended', async () => {
    const tables = await tablesOf(servers.cloud.app.services)
    const arrived = await delayed(
      // Somebody is still writing, as the change log sees it.
      (tx) => sql`select pg_advisory_xact_lock_shared(727010, hashtext(${peer.companyId}))`.execute(tx),
      () => pull(servers.cloud.app.services, tables, peer, position, null),
    )
    expect(await lastSeen()).toBe(arrived)
  })

  it('is when its changes arrived, not when they could be stored', async () => {
    const tables = await tablesOf(servers.cloud.app.services)
    const arrived = await delayed(
      (tx) => sql`select id from platform.sync_peer where id = ${peer.id} for update`.execute(tx),
      () =>
        push(servers.cloud.app.services, tables, peer, {
          from: position,
          to: position,
          received: null,
          changes: [],
        }),
    )
    expect(await lastSeen()).toBe(arrived)
  })
})
