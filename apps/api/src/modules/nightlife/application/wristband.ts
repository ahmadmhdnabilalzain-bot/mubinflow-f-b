import type { Ctx } from '../../../platform/context.ts'
import { carryIdCheck } from '../../ordering/index.ts'
import { tonight } from './shared.ts'

/**
 * What the door saw of the guest wearing a wristband tonight, carried onto their tab or table. Only a wristband
 * that let in one person counts: one ID seen for a group says nothing about the others.
 */
export async function carryDoorId(
  ctx: Ctx,
  orderId: string,
  wristband: string,
): Promise<{ checkedBy: string | null }> {
  const event = await tonight(ctx)
  const seen = event
    ? await ctx.tx
        .selectFrom('nightlife.admission')
        .select(['idAge', 'byName', 'people'])
        .where('eventId', '=', event.id)
        .where('wristband', '=', wristband)
        .where('direction', '=', 'in')
        .where('reentry', '=', false)
        .executeTakeFirst()
    : undefined
  if (!seen?.idAge || seen.people !== 1) return { checkedBy: null }
  await carryIdCheck(ctx, orderId, { age: seen.idAge, by: seen.byName })
  return { checkedBy: seen.byName }
}
