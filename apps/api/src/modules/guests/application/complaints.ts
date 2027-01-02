import type { Ctx } from '../../../platform/context.ts'

/** The latest time each of these guests was unhappy: three stars or fewer. */
export async function lastComplaints(ctx: Ctx, guestIds: readonly string[]) {
  if (guestIds.length === 0) return new Map<string, { at: string; rating: number; comment: string | null }>()
  const rows = await ctx.tx
    .selectFrom('guests.feedback')
    .select(['guestId', 'at', 'rating', 'comment'])
    .where('guestId', 'in', [...guestIds])
    .where('rating', '<=', 3)
    .orderBy('at')
    .execute()
  // Later ones replace earlier ones.
  return new Map(rows.map((r) => [r.guestId as string, { at: r.at, rating: r.rating, comment: r.comment }]))
}
