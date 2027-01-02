import type { Ctx } from '../../../platform/context.ts'

/** Venue servers that are in charge of a branch, and when each was last heard from. Only the cloud knows this. */
export async function venuesSeen(
  ctx: Ctx,
): Promise<{ branchId: string; name: string; lastSeenAt: string }[]> {
  const peers = await ctx.tx
    .selectFrom('platform.syncPeer')
    .select(['branchId', 'name', 'lastSeenAt'])
    .where('kind', '=', 'venue')
    .where('revokedAt', 'is', null)
    .where('state', '=', 'live')
    .execute()
  return peers.flatMap((p) =>
    p.branchId && p.lastSeenAt ? [{ branchId: p.branchId, name: p.name, lastSeenAt: p.lastSeenAt }] : [],
  )
}
