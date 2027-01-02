import type { Ctx } from '../../../platform/context.ts'
import { closeOpenPayments } from '../../payments/index.ts'
import { LIMITS } from '../domain/guest.ts'
import { cancelOrder } from './orders.ts'
import { hasPayments, loadState, lockOrder } from './state.ts'

/**
 * Gives up orders that were to be paid first and were not. The payment pages are closed before anything is cancelled,
 * so a guest who paid in the last moment gets their food, and money that arrives after that is written down for a
 * person to give back.
 */
export async function expireUnpaid(ctx: Ctx): Promise<void> {
  const due = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['id', 'payBy'])
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .where('payBy', '<=', ctx.now.toISOString())
    .orderBy('payBy')
    .limit(50)
    .execute()
  for (const { id, payBy } of due) {
    const checks = await ctx.tx
      .selectFrom('ordering.guestCheck')
      .select('id')
      .where('orderId', '=', id)
      .where('status', '=', 'open')
      .orderBy('id')
      .execute()
    let busy = false
    for (const check of checks) {
      if ((await closeOpenPayments(ctx, check.id)) === 'busy') busy = true
    }
    const givenUp = Date.parse(payBy as string) + LIMITS.payGraceMinutes * 60_000
    if (busy && ctx.now.getTime() < givenUp) continue
    const order = await lockOrder(ctx, id)
    if (order.status !== 'open' || !order.payBy) continue
    // Partly paid at the till: the people there are looking after it.
    if (hasPayments(await loadState(ctx, order))) continue
    await cancelOrder(ctx, id, { reason: 'Not paid in time', made: false })
  }
}
