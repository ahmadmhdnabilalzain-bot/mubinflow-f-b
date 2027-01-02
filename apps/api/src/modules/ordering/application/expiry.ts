import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { closeOpenPayments } from '../../payments/index.ts'
import { LIMITS } from '../domain/guest.ts'
import { cancelOrder } from './orders.ts'
import { hasPayments, loadState, lockOrder } from './state.ts'

/** Holds an order another module opened to be paid by a moment, after which it is given up like any unpaid one. */
export async function payOrderBy(ctx: Ctx, orderId: string, payBy: string): Promise<void> {
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ payBy })
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .execute()
}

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
    .limit(20)
    .execute()
  for (const { id, payBy } of due) {
    // One order that cannot be given up now does not keep the others waiting.
    await sql`savepoint expire`.execute(ctx.tx)
    try {
      await giveUpOrder(ctx, id, payBy as string)
      await sql`release savepoint expire`.execute(ctx.tx)
    } catch (error) {
      await sql`rollback to savepoint expire`.execute(ctx.tx)
      ctx.services.log.error({ err: error, orderId: id }, 'Could not give up an unpaid order')
    }
  }
}

async function giveUpOrder(ctx: Ctx, id: string, payBy: string): Promise<void> {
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
  const givenUp = Date.parse(payBy) + LIMITS.payGraceMinutes * 60_000
  if (busy && ctx.now.getTime() < givenUp) return
  const order = await lockOrder(ctx, id)
  if (order.status !== 'open' || !order.payBy) return
  // Partly paid at the till: the people there are looking after it.
  if (hasPayments(await loadState(ctx, order))) return
  await cancelOrder(ctx, id, { reason: 'Not paid in time', made: false })
  // Kept on an order given up for this, so that the guest is told why.
  await ctx.tx.updateTable('ordering.guestOrder').set({ payBy }).where('id', '=', id).execute()
}
