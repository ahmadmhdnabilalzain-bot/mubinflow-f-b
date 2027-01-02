import type { Ctx } from '../../../platform/context.ts'
import { stableId } from '../infrastructure/stable.ts'

/** Notes that a profile was erased or merged away. False when this server had noted it before. */
export async function remember(
  ctx: Ctx,
  guestId: string,
  what: 'erased' | 'merged',
  intoId: string | null,
): Promise<boolean> {
  const added = await ctx.tx
    .insertInto('guests.forgotten')
    .values({
      id: stableId('guests.forgotten', guestId, what),
      companyId: ctx.companyId,
      guestId,
      what,
      intoId,
    })
    .onConflict((c) => c.columns(['companyId', 'guestId', 'what']).doNothing())
    .returning('id')
    .executeTakeFirst()
  return added !== undefined
}
