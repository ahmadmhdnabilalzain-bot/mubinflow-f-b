import type { Ctx } from '../../../platform/context.ts'

/** What other modules may know about venue servers and the link to the cloud. */

export interface LinkedBranch {
  /** The branch this venue server runs. */
  branchId: string
  /** How far this computer's clock is ahead of the cloud's, as of the last connection. */
  clockSkewMs: number | null
}

/** Null on the cloud, and on a venue server that works on its own. */
export async function linkedBranch(ctx: Ctx): Promise<LinkedBranch | null> {
  if (ctx.services.config.nodeKind !== 'venue') return null
  const row = await ctx.tx
    .selectFrom('platform.syncPeer')
    .select(['branchId', 'clockSkewMs'])
    .where('kind', '=', 'cloud')
    .where('revokedAt', 'is', null)
    .executeTakeFirst()
  return row?.branchId ? { branchId: row.branchId, clockSkewMs: row.clockSkewMs } : null
}

export interface VenueServerInfo {
  id: string
  branchId: string
  name: string
  state: 'waiting' | 'copying' | 'live'
  online: boolean
  lastSeenAt: string | null
  pairedAt: string | null
  clockSkewMs: number | null
}

/** The venue servers of this company, on the cloud. */
export async function venueServers(ctx: Ctx, isOnline: (id: string) => boolean = () => false) {
  const peers = await ctx.tx
    .selectFrom('platform.syncPeer')
    .selectAll()
    .where('kind', '=', 'venue')
    .where('revokedAt', 'is', null)
    .where('state', '<>', 'replaced')
    .orderBy('createdAt')
    .execute()
  return peers.map(
    (p): VenueServerInfo => ({
      id: p.id,
      branchId: p.branchId ?? '',
      name: p.name,
      state: p.state === 'waiting' || p.state === 'copying' ? p.state : 'live',
      online: isOnline(p.id),
      lastSeenAt: p.lastSeenAt,
      pairedAt: p.pairedAt,
      clockSkewMs: p.clockSkewMs,
    }),
  )
}
