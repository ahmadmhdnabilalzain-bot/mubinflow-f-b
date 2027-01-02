import type { Ctx } from '../../../platform/context.ts'
import { eraseGuest } from './privacy.ts'

/** Forgets every guest of the company, for one that leaves. Returns how many. */
export async function eraseAllGuests(ctx: Ctx): Promise<number> {
  const guests = await ctx.tx
    .selectFrom('guests.guest')
    .select('id')
    .where('mergedInto', 'is', null)
    .where('erasedAt', 'is', null)
    .execute()
  for (const { id } of guests) await eraseGuest(ctx, id)
  return guests.length
}
