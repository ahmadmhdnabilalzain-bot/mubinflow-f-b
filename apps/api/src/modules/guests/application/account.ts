import type { Ctx } from '../../../platform/context.ts'
import { lockGuest, refreshSearch, requireGuest } from './profiles.ts'

/** The id and every id that was merged into it: older records still carry those. */
export async function profileIds(ctx: Ctx, guestId: string): Promise<string[]> {
  const ids = [guestId]
  for (let i = 0; i < ids.length && ids.length < 50; i++) {
    const merged = await ctx.tx
      .selectFrom('guests.guest')
      .select('id')
      .where('mergedInto', '=', ids[i] ?? '')
      .execute()
    ids.push(...merged.map((m) => m.id).filter((id) => !ids.includes(id)))
  }
  return ids
}

/** What guests may change about themselves. Their number is proved by a code, so it is not changed here. */
export async function renameGuest(
  ctx: Ctx,
  guestId: string,
  to: { name: string; language: 'en' | 'ar' },
): Promise<void> {
  const guest = await requireGuest(ctx, guestId)
  await lockGuest(ctx, guest.id)
  await ctx.tx.updateTable('guests.guest').set(to).where('id', '=', guest.id).execute()
  await refreshSearch(ctx, guest.id)
  await ctx.audit('guests.updated', { entity: 'guest', entityId: guest.id })
  await ctx.live('guests', { id: guest.id })
}
