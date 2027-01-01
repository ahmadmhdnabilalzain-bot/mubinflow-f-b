import { randomInt } from 'node:crypto'
import type { BodyOf, SyncChange, SyncConflict, syncApi, VenueServer } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { hashToken } from '../../../platform/crypto.ts'
import { AppError, conflict, notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'
import { startNewSeries } from '../../tax/index.ts'
import type { VenueConnections } from '../infrastructure/venue-connections.ts'

const CODE_MINUTES = 30
/** How long a server that was replaced may still deliver sales it made before. */
const LATE_DAYS = 30
// Without letters and digits that look alike.
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTVWXYZ23456789'

const activePeers = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('platform.syncPeer')
    .selectAll()
    .where('kind', '=', 'venue')
    .where('revokedAt', 'is', null)
    .where('state', '<>', 'replaced')

export async function listServers(ctx: Ctx, connections: VenueConnections): Promise<VenueServer[]> {
  const peers = await activePeers(ctx).orderBy('createdAt').execute()
  const waiting = await ctx.tx
    .selectFrom('platform.syncWaiting')
    .select(['peerId', (eb) => eb.fn.countAll<number>().as('count')])
    .groupBy('peerId')
    .execute()
  return peers.map((p) => ({
    id: p.id,
    branchId: p.branchId ?? '',
    name: p.name,
    state: p.state === 'waiting' || p.state === 'copying' ? p.state : 'live',
    online: connections.isOnline(p.id),
    lastSeenAt: p.lastSeenAt,
    version: p.version,
    clockSkewMs: p.clockSkewMs,
    waitingChanges: Number(waiting.find((w) => w.peerId === p.id)?.count ?? 0),
    lastError: p.lastError,
  }))
}

/** Makes the code that is typed on the new server. Nothing changes for the branch until that server has a full copy. */
export async function connectVenue(ctx: Ctx, branchId: string, input: BodyOf<typeof syncApi.connectVenue>) {
  await getBranch(ctx, branchId)
  await ctx.lock('sync.servers')
  const existing = await activePeers(ctx).where('branchId', '=', branchId).execute()
  if (existing.some((p) => p.state !== 'waiting')) {
    throw conflict('server_exists', 'This branch already has its own server')
  }
  await ctx.tx
    .updateTable('platform.syncPeer')
    .set({ revokedAt: ctx.now.toISOString(), pairingCodeHash: null })
    .where('branchId', '=', branchId)
    .where('state', '=', 'waiting')
    .execute()
  const code = Array.from({ length: 10 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
  const expiresAt = new Date(ctx.now.getTime() + CODE_MINUTES * 60_000).toISOString()
  const id = ctx.newId()
  await ctx.tx
    .insertInto('platform.syncPeer')
    .values({
      id,
      companyId: ctx.companyId,
      branchId,
      kind: 'venue',
      name: input.name,
      pairingCodeHash: hashToken(code),
      pairingExpiresAt: expiresAt,
    })
    .execute()
  await ctx.audit('sync.server_prepared', {
    entity: 'branch',
    entityId: branchId,
    details: { name: input.name },
  })
  await ctx.live('sync', { id, branchId: null })
  return { id, code, expiresAt }
}

/**
 * Moves a branch back to the cloud. Normally the venue server sends everything it has first. When it is lost, the cloud
 * takes over with what it has, and a new invoice series starts so no number is ever used twice.
 */
export async function takeBack(
  ctx: Ctx,
  connections: VenueConnections,
  branchId: string,
  input: BodyOf<typeof syncApi.takeBack>,
): Promise<{ ok: true }> {
  await ctx.lock('sync.servers')
  const peer = await activePeers(ctx).where('branchId', '=', branchId).executeTakeFirst()
  if (!peer) throw notFound('Server')
  const inCharge = peer.state === 'live' || peer.state === 'releasing'
  if (inCharge && !input.force) {
    if (!connections.isOnline(peer.id)) {
      throw new AppError(409, 'venue_offline', 'The server in this venue is not connected')
    }
    if (!(await connections.release(peer.id))) {
      throw new AppError(
        409,
        'venue_no_answer',
        'The server in this venue did not finish sending its records',
      )
    }
  }
  const replaced = inCharge && input.force
  await ctx.tx
    .updateTable('platform.syncPeer')
    .set({
      pairingCodeHash: null,
      ...(replaced
        ? { state: 'replaced', revokedAt: new Date(ctx.now.getTime() + LATE_DAYS * 86_400_000).toISOString() }
        : { revokedAt: ctx.now.toISOString() }),
    })
    .where('id', '=', peer.id)
    .execute()
  await ctx.tx
    .updateTable('identity.branch')
    .set({ runMode: 'cloud', nodeId: null })
    .where('id', '=', branchId)
    .execute()
  if (replaced) await startNewSeries(ctx, branchId)
  await ctx.audit(replaced ? 'sync.server_replaced' : 'sync.server_released', {
    entity: 'branch',
    entityId: branchId,
    details: { name: peer.name },
  })
  await ctx.live('sync', { id: peer.id, branchId: null })
  return { ok: true }
}

export async function listConflicts(ctx: Ctx): Promise<SyncConflict[]> {
  const rows = await ctx.tx
    .selectFrom('platform.syncConflict')
    .select(['id', 'tableName', 'rowId', 'kept', 'dropped', 'reason', 'createdAt'])
    .where('resolvedAt', 'is', null)
    .orderBy('createdAt', 'desc')
    .limit(200)
    .execute()
  // Tried again with every exchange, so these solve themselves once one of the two is changed.
  const duplicates = await ctx.tx
    .selectFrom('platform.syncWaiting')
    .select(['rowId', 'tableName', 'change', 'createdAt'])
    .where('error', 'like', 'duplicate key%')
    .orderBy('createdAt', 'desc')
    .limit(200)
    .execute()
  return [
    ...(rows as SyncConflict[]),
    ...duplicates.map((d) => ({
      id: d.rowId,
      tableName: d.tableName,
      rowId: d.rowId,
      kept: null,
      dropped: (d.change as unknown as SyncChange).data,
      reason: 'duplicate' as const,
      createdAt: d.createdAt,
    })),
  ]
}

export async function resolveConflict(ctx: Ctx, id: string): Promise<{ ok: true }> {
  const row = await ctx.tx
    .updateTable('platform.syncConflict')
    .set({ resolvedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .returning('id')
    .executeTakeFirst()
  if (!row) throw notFound('Conflict')
  return { ok: true }
}
