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

/** A venue's server checks in every quarter of a minute: this long without a word and it is cut off. */
const SILENT_MS = 3 * 60_000

/** Branches whose own server the cloud has not heard from, so that their newest records are not here yet. */
export async function silentVenues(ctx: Ctx) {
  const limit = ctx.now.getTime() - SILENT_MS
  return (await venuesSeen(ctx)).filter((v) => Date.parse(v.lastSeenAt) < limit)
}
