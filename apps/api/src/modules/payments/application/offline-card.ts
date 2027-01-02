/**
 * A venue server that is cut off goes by the balances it last received: the same card may be spent elsewhere
 * meanwhile. So one card pays only up to the venue's limit until the line is back.
 */
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { lineIsDown, venueLink } from '../../sync/index.ts'
import { tillSettings } from './settings.ts'

/** The venue's limit while the line is down, or null while the balance can be trusted. */
export async function offlineCardLimit(ctx: Ctx): Promise<number | null> {
  if (!lineIsDown(ctx.services)) return null
  return (await tillSettings(ctx)).offlineCardFils
}

/** Refuses what would take this card past the limit of the present cut. The card must be locked already. */
export async function assertOfflineRoom(ctx: Ctx, accountId: string, amountFils: number): Promise<void> {
  const limit = await offlineCardLimit(ctx)
  if (limit === null) return
  // Everything it paid here since the cloud was last heard from.
  const since = (await venueLink(ctx.services, ctx)).lastSeenAt
  const used = await ctx.tx
    .selectFrom('payments.payment')
    .select((eb) => eb.fn.coalesce(eb.fn.sum<string>('amountFils'), eb.val('0')).as('amount'))
    .select((eb) => eb.fn.coalesce(eb.fn.sum<string>('tipFils'), eb.val('0')).as('tip'))
    .where('valueAccountId', '=', accountId)
    .$if(since !== null, (q) => q.where('takenAt', '>=', since as string))
    .executeTakeFirstOrThrow()
  const left = Math.max(0, limit - Number(used.amount) - Number(used.tip))
  if (amountFils > left) {
    throw invalid(
      'offline_card_limit',
      'The line is down: this card may not pay that much until it is back',
      {
        leftFils: left,
      },
    )
  }
}
