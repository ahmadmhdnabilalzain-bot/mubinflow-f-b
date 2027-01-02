import { localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { AFTER_VISIT_DAYS, cutoff, daysAgo, privacySettings } from '../../../platform/privacy.ts'

/**
 * An allergy told for one meal is not kept after it: nobody agreed to more. Who ordered, and where to, goes after
 * the period the owner set. The bill, the dishes and the money stay.
 */
export async function forgetOldOrders(ctx: Ctx): Promise<void> {
  const served = localDate(daysAgo(ctx.now, AFTER_VISIT_DAYS))
  const old = ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('status', '<>', 'open')
    .where('businessDay', '<', served)
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ allergyConflicts: [], allergyConfirmedBy: null })
    .where('orderId', 'in', old)
    .where((eb) => eb(eb.fn('cardinality', ['allergyConflicts']), '>', 0))
    .execute()
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ allergies: [] })
    .where('id', 'in', old)
    .where((eb) => eb(eb.fn('cardinality', ['allergies']), '>', 0))
    .execute()
  const { orderMonths } = await privacySettings(ctx)
  if (!orderMonths) return
  const result = await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ customerName: null, phone: null, address: null, car: null, note: null })
    .where('id', 'in', old.where('businessDay', '<', localDate(cutoff(ctx.now, orderMonths))))
    .where((eb) =>
      eb.or([
        eb('customerName', 'is not', null),
        eb('phone', 'is not', null),
        eb('address', 'is not', null),
        eb('car', 'is not', null),
        eb('note', 'is not', null),
      ]),
    )
    .executeTakeFirst()
  const count = Number(result.numUpdatedRows)
  if (count) await ctx.audit('privacy.orders_forgotten', { details: { count } })
}
