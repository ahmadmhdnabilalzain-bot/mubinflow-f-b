import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { cutoff, privacySettings } from '../../../platform/privacy.ts'

/** Takes the customer out of delivery app orders older than the owner keeps orders. The figures stay. */
export async function forgetOldAppOrders(ctx: Ctx): Promise<void> {
  const { orderMonths } = await privacySettings(ctx)
  if (!orderMonths) return
  await ctx.tx
    .updateTable('channels.appOrder')
    .set({ customerName: null, phone: null, address: null, note: null })
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '<', localDate(cutoff(ctx.now, orderMonths)))
    .where((eb) =>
      eb.or([
        eb('customerName', 'is not', null),
        eb('phone', 'is not', null),
        eb('address', 'is not', null),
        eb('note', 'is not', null),
      ]),
    )
    .execute()
}
