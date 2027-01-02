import type {
  CopyPage,
  PairRequest,
  PairResponse,
  PullPage,
  PushRequest,
  PushResponse,
  RecoverRequest,
  ServerHello,
  SyncChange,
} from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import { companyKey } from '../../../platform/company-key.ts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken, newToken } from '../../../platform/crypto.ts'
import { json, withSystem } from '../../../platform/db.ts'
import { AppError } from '../../../platform/errors.ts'
import { runAs } from '../../../platform/http.ts'
import { readMigrations } from '../../../platform/migrate.ts'
import type { Services } from '../../../platform/services.ts'
import { reserveSeries } from '../../tax/index.ts'
import { applyChanges } from '../infrastructure/applier.ts'
import { copyRows, readChanges, settledThrough } from '../infrastructure/change-log.ts'
import { loadSyncTables, type SyncTables, splitWrites } from '../infrastructure/tables.ts'

/** What the cloud does when a venue server calls. */

export interface VenuePeer {
  id: string
  companyId: string
  branchId: string
  nodeId: string
  state: 'copying' | 'live' | 'releasing' | 'replaced'
  name: string
  /** Set when this server must send everything it holds. */
  recoverId: string | null
}

const released = () => refused('released', 'This branch runs in the cloud now', 410)
const refused = (code: string, message: string, status = 401) => new AppError(status, code, message)

export async function venuePeer(services: Services, authorization: string | undefined): Promise<VenuePeer> {
  const token = /^Bearer (.+)$/.exec(authorization ?? '')?.[1]
  if (!token) throw refused('unknown_server', 'This server is not connected')
  const peer = await withSystem(services.db, (tx) =>
    tx
      .selectFrom('platform.syncPeer')
      .selectAll()
      .where('tokenHash', '=', hashToken(token))
      .where('kind', '=', 'venue')
      .executeTakeFirst(),
  )
  if (!peer?.branchId || !peer.nodeId || peer.state === 'waiting') {
    throw refused('unknown_server', 'This server is not connected')
  }
  // A server that was replaced while it was away may still deliver its last sales for a while.
  if (peer.revokedAt && peer.revokedAt <= services.clock.now().toISOString()) throw released()
  return { ...peer, branchId: peer.branchId, nodeId: peer.nodeId, state: peer.state }
}

/**
 * What a replaced server has no say in any more: people and their rights, settings, and above all the numbers, which the
 * cloud has gone on counting. Its late sales are welcome.
 */
const DECIDED_HERE = /^(identity\..*|platform\.(counter|setting)|tax\.number_series)$/

/** A server that was replaced may be lost or stolen. It gets nothing any more. */
export function mustServe(peer: VenuePeer): void {
  if (peer.state === 'replaced') throw released()
}

const asPeer = <T>(services: Services, peer: VenuePeer, work: (ctx: Ctx) => Promise<T>) =>
  runAs(services, { companyId: peer.companyId, branchId: peer.branchId, actor: SYSTEM_ACTOR }, work)

function checkVersion(hello: z.output<typeof ServerHello>): void {
  const known = new Set(readMigrations().map((m) => m.name))
  if (hello.migrations.some((m) => !known.has(m))) {
    throw refused('cloud_older', 'The cloud must be updated before this server', 409)
  }
}

export async function pair(
  services: Services,
  request: z.output<typeof PairRequest>,
): Promise<z.input<typeof PairResponse>> {
  checkVersion(request)
  if (request.nodeId === services.nodeId) {
    throw refused('same_server', 'This server is a copy of the cloud. Install it fresh.', 409)
  }
  const now = services.clock.now()
  const token = newToken()
  const found = await withSystem(services.db, async (tx) => {
    const peer = await tx
      .updateTable('platform.syncPeer')
      .set({
        nodeId: request.nodeId,
        tokenHash: hashToken(token),
        pairingCodeHash: null,
        pairingExpiresAt: null,
        pairedAt: now.toISOString(),
        state: 'copying',
        version: request.version,
        clockSkewMs: Date.parse(request.clock) - now.getTime(),
        lastSeenAt: now.toISOString(),
        recoverId: request.holds ? crypto.randomUUID() : null,
      })
      .where('pairingCodeHash', '=', hashToken(request.code))
      // A server that still holds records may only come back to the branch they belong to.
      .$if(request.holds !== undefined, (q) =>
        q
          .where('companyId', '=', request.holds?.companyId ?? '')
          .where('branchId', '=', request.holds?.branchId ?? ''),
      )
      .where('pairingExpiresAt', '>', now.toISOString())
      .where('revokedAt', 'is', null)
      .where('state', '=', 'waiting')
      .returning(['id', 'companyId', 'branchId'])
      .executeTakeFirst()
    if (!peer?.branchId) return null
    const key = await companyKey(tx, services, peer.companyId)
    return tx
      .selectFrom('identity.branch as b')
      .innerJoin('identity.company as c', 'c.id', 'b.companyId')
      .select(['b.id as branchId', 'b.name as branchName', 'c.id as companyId', 'c.name as companyName'])
      .where('b.id', '=', peer.branchId)
      .executeTakeFirstOrThrow()
      .then((about) => ({ ...about, peerId: peer.id, companyKey: key.toString('base64url') }))
  })
  if (!found) throw refused('wrong_code', 'This code is not right or has expired')
  return { ...found, token, cloudNodeId: services.nodeId }
}

export async function hello(services: Services, peer: VenuePeer, about: z.output<typeof ServerHello>) {
  checkVersion(about)
  if (peer.recoverId && !about.recovers) {
    throw refused('venue_older', 'Update this server. The cloud needs it to send back its records.', 409)
  }
  const now = services.clock.now()
  await asPeer(services, peer, (ctx) =>
    ctx.tx
      .updateTable('platform.syncPeer')
      .set({
        version: about.version,
        clockSkewMs: Date.parse(about.clock) - now.getTime(),
        lastSeenAt: now.toISOString(),
      })
      .where('id', '=', peer.id)
      .execute(),
  )
  return { state: peer.state, clock: now.toISOString() }
}

const busy = () => refused('busy', 'The cloud is busy. Trying again shortly.', 503)

/**
 * One page of the first copy. Work that was under way when the server was connected is not in the change log, so copying
 * only starts once it has ended. Later changes are in the log and follow after the copy.
 */
export async function copy(
  services: Services,
  tables: SyncTables,
  peer: VenuePeer,
  cursor: string | null,
): Promise<z.input<typeof CopyPage>> {
  mustServe(peer)
  const position = cursor ? 0 : await settledThrough(services.db, peer.companyId)
  if (position === null) throw busy()
  const page = await asPeer(services, peer, ({ tx }) => copyRows(tx, tables, peer.branchId, cursor))
  return { ...page, tables: tables.inOrder.map((t) => t.name), position: cursor ? null : position }
}

export async function pull(
  services: Services,
  tables: SyncTables,
  peer: VenuePeer,
  after: number,
  confirmed: number | null,
): Promise<z.input<typeof PullPage>> {
  // When the venue was heard: waiting for earlier writing must not make a request from before an outage look later.
  const heard = services.clock.now().toISOString()
  const through = await settledThrough(services.db, peer.companyId)
  return asPeer(services, peer, async (ctx) => {
    const { tx } = ctx
    // A backup may have been put back without the step that says so. Then this database knows less of the venue than it
    // once confirmed, or the venue has read further than this log goes.
    const known = await tx
      .selectFrom('platform.syncPeer')
      .select('receivedPosition')
      .where('id', '=', peer.id)
      .executeTakeFirstOrThrow()
    const forgot = confirmed !== null && confirmed > (known.receivedPosition ?? 0)
    const lost = peer.state !== 'replaced' && (forgot || (through !== null && after > through))
    const recover = peer.recoverId ?? (lost ? crypto.randomUUID() : null)
    if (recover) {
      await tx
        .updateTable('platform.syncPeer')
        .set({ recoverId: recover, ackedPosition: 0, lastSeenAt: heard })
        .where('id', '=', peer.id)
        .execute()
      return { changes: [], position: after, more: false, state: peer.state, recover }
    }
    await tx
      .updateTable('platform.syncPeer')
      .set({ ackedPosition: after, lastSeenAt: heard })
      .where('id', '=', peer.id)
      .execute()
    // Somebody here is still writing: the venue asks again at once, or it would hear of it much later.
    if (peer.state === 'replaced' || through === null) {
      return { changes: [], position: after, more: peer.state !== 'replaced', state: peer.state }
    }
    // Something may have been solved here since, such as an email address that existed twice.
    await applyChanges(ctx, peer, [])
    const to = { kind: 'venue', node: peer.nodeId, branchId: peer.branchId } as const
    return { ...(await readChanges(tx, tables, { after, through }, to)), state: peer.state }
  })
}

export async function push(
  services: Services,
  tables: SyncTables,
  peer: VenuePeer,
  request: z.output<typeof PushRequest>,
): Promise<z.input<typeof PushResponse>> {
  const result = await asPeer(services, peer, async (ctx) => {
    const row = await ctx.tx
      .selectFrom('platform.syncPeer')
      .select(['receivedPosition', 'ackedPosition'])
      .where('id', '=', peer.id)
      .forUpdate()
      .executeTakeFirstOrThrow()
    // The answer to an earlier push got lost: say how far we are, and the venue continues from there.
    if (row.receivedPosition !== null && row.receivedPosition > request.from) {
      return { position: row.receivedPosition, files: [] }
    }
    const acked = request.received ?? row.ackedPosition
    const allowed =
      peer.state === 'replaced' ? request.changes.filter((c) => !DECIDED_HERE.test(c.table)) : request.changes
    const writer = { branchId: peer.branchId, nodeId: peer.nodeId, replaced: peer.state === 'replaced' }
    const { own, foreign, refused } = await splitWrites(ctx.tx, tables, allowed, writer)
    await setAside(ctx, peer, foreign, 'other_branch')
    await setAside(ctx, peer, refused, 'not_allowed')
    const { applied } = await applyChanges(ctx, peer, own, { unsentAfter: acked })
    await ctx.tx
      .updateTable('platform.syncPeer')
      .set({
        receivedPosition: request.to,
        ackedPosition: acked,
        lastSeenAt: ctx.now.toISOString(),
        lastError: null,
      })
      .where('id', '=', peer.id)
      .execute()
    if (peer.state === 'replaced' && applied.length > 0) {
      await ctx.notify({
        kind: 'sync.late_records',
        severity: 'warning',
        params: { name: peer.name },
        permission: 'sync.manage',
        link: '/settings/servers',
        dedupeKey: `sync.late_records:${peer.id}`,
      })
    }
    return {
      position: request.to,
      files: applied.filter((c) => c.table === 'platform.file' && c.op !== 'DELETE').map((c) => c.id),
    }
  })
  return { position: result.position, missingFiles: await withoutContent(services, result.files) }
}

/**
 * Takes back what a venue server holds, after a backup was put back here. The later version of each record wins, as
 * always, so what was changed in the cloud since the backup stays.
 */
export async function recover(
  services: Services,
  tables: SyncTables,
  peer: VenuePeer,
  request: z.output<typeof RecoverRequest>,
): Promise<{ missingFiles: string[] }> {
  mustServe(peer)
  if (peer.recoverId !== request.recover) {
    throw refused('not_asked', 'The cloud did not ask for these records', 409)
  }
  const files = await asPeer(services, peer, async (ctx) => {
    // The same limits as for every push: a computer in a back office gains nothing by being asked.
    const writer = { branchId: peer.branchId, nodeId: peer.nodeId, replaced: false }
    const { own, foreign, refused } = await splitWrites(ctx.tx, tables, request.changes, writer)
    // The venue also sends its copies of what others wrote. Shown to the owner is what it wrote itself, and what the
    // cloud lost with the backup and may not simply take back.
    const itsOwn = (changes: readonly SyncChange[]) => changes.filter((c) => c.node === peer.nodeId)
    await setAside(ctx, peer, itsOwn(foreign), 'other_branch')
    await setAside(ctx, peer, await newerThanHere(ctx, refused), 'not_allowed')
    const { applied } = await applyChanges(ctx, peer, own)
    return applied.filter((c) => c.table === 'platform.file' && c.op !== 'DELETE').map((c) => c.id)
  })
  // Also the content of files whose record the backup had, but whose content it did not.
  const sent = request.changes.filter((c) => c.table === 'platform.file' && c.node === peer.nodeId)
  return { missingFiles: await withoutContent(services, [...new Set([...files, ...sent.map((c) => c.id)])]) }
}

export async function recovered(services: Services, peer: VenuePeer, id: string): Promise<{ ok: true }> {
  await asPeer(services, peer, async (ctx) => {
    const done = await ctx.tx
      .updateTable('platform.syncPeer')
      .set({ recoverId: null })
      .where('id', '=', peer.id)
      .where('recoverId', '=', id)
      .returning('id')
      .executeTakeFirst()
    if (done) await ctx.audit('sync.records_recovered', { details: { name: peer.name } })
  })
  return { ok: true }
}

/** Of records this server may not write, those the cloud has lost or holds in an older version. */
async function newerThanHere(ctx: Ctx, changes: readonly SyncChange[]): Promise<SyncChange[]> {
  const newer: SyncChange[] = []
  for (const [name, group] of Map.groupBy(changes, (c) => c.table)) {
    const { rows } = await sql<{ id: string; rowVersion: string }>`
      select t.id, t.row_version from ${sql.table(name)} as t
      where t.id in (${sql.join(group.map((c) => c.id))})`.execute(ctx.tx)
    const here = new Map(rows.map((r) => [r.id, Number(r.rowVersion)]))
    newer.push(...group.filter((c) => Number(c.data?.row_version ?? 0) > (here.get(c.id) ?? -1)))
  }
  return newer
}

/** Keeps records that were not accepted where the owner can see them, without holding up the rest. */
async function setAside(
  ctx: Ctx,
  peer: VenuePeer,
  changes: readonly SyncChange[],
  reason: 'other_branch' | 'not_allowed',
): Promise<void> {
  if (changes.length === 0) return
  ctx.services.log.warn(
    { peer: peer.id, rows: changes.length, reason },
    'A venue sent records it may not write',
  )
  await ctx.tx
    .insertInto('platform.syncConflict')
    .values(
      changes.map((c) => ({
        companyId: ctx.companyId,
        tableName: c.table,
        rowId: c.id,
        kept: null,
        dropped: json(c.data ?? {}),
        reason,
      })),
    )
    .execute()
}

export async function withoutContent(services: Services, ids: readonly string[]): Promise<string[]> {
  const missing: string[] = []
  for (const id of ids) if (!(await services.files.has(id))) missing.push(id)
  return missing
}

/** The venue server has everything: from now on it is in charge of the branch. */
export async function goLive(services: Services, peer: VenuePeer): Promise<{ reach: number }> {
  await waitForEvents(services, peer)
  await asPeer(services, peer, async (ctx) => {
    await ctx.lock('sync.servers')
    const now = await ctx.tx
      .selectFrom('platform.syncPeer')
      .select(['state', 'revokedAt'])
      .where('id', '=', peer.id)
      .executeTakeFirstOrThrow()
    if (now.state === 'live' && !now.revokedAt) return // The answer to an earlier call got lost.
    if (now.state !== 'copying' || now.revokedAt) throw released()
    await reserveSeries(ctx, peer.branchId)
    await ctx.tx
      .updateTable('identity.branch')
      .set({ runMode: 'venue', nodeId: peer.nodeId })
      .where('id', '=', peer.branchId)
      .execute()
    await ctx.tx.updateTable('platform.syncPeer').set({ state: 'live' }).where('id', '=', peer.id).execute()
    await ctx.audit('sync.server_live', {
      entity: 'branch',
      entityId: peer.branchId,
      details: { name: peer.name },
    })
    await ctx.live('sync', { id: peer.id, branchId: null })
  })
  // Cloud work on this branch that began before this moment must reach the venue before it starts.
  const reach = await settledThrough(services.db, peer.companyId)
  if (reach === null) throw busy()
  return { reach }
}

/** Events of this branch that the cloud still has to work through. */
async function waitForEvents(services: Services, peer: VenuePeer): Promise<void> {
  for (let i = 0; i < 50; i++) {
    const open = await asPeer(services, peer, ({ tx }) =>
      tx
        .selectFrom('platform.eventDelivery as d')
        .innerJoin('platform.event as e', 'e.id', 'd.eventId')
        .select('d.id')
        .where('d.status', '=', 'pending')
        .where('d.attempts', '=', 0)
        .where('e.branchId', '=', peer.branchId)
        .limit(1)
        .executeTakeFirst(),
    )
    if (!open) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

/** Files of this company's venue server whose content never arrived. */
export async function missingFiles(
  services: Services,
  peer: VenuePeer,
  ids: readonly string[],
): Promise<string[]> {
  if (ids.length === 0) return []
  const known = await asPeer(services, peer, ({ tx }) =>
    tx.selectFrom('platform.file').select('id').where('id', 'in', ids).execute(),
  )
  return withoutContent(
    services,
    known.map((k) => k.id),
  )
}

/** What a venue may fetch: files of its company, without those that only some people may open. */
export async function mayFetchFile(services: Services, peer: VenuePeer, id: string): Promise<boolean> {
  const row = await asPeer(services, peer, ({ tx }) =>
    tx
      .selectFrom('platform.file')
      .select('id')
      .where('id', '=', id)
      .where('permission', 'is', null)
      .executeTakeFirst(),
  )
  return row !== undefined
}

export async function ownsFile(services: Services, peer: VenuePeer, id: string): Promise<boolean> {
  const row = await asPeer(services, peer, ({ tx }) =>
    tx.selectFrom('platform.file').select('id').where('id', '=', id).executeTakeFirst(),
  )
  return row !== undefined
}

export async function tablesOf(services: Services): Promise<SyncTables> {
  return withSystem(services.db, loadSyncTables)
}
