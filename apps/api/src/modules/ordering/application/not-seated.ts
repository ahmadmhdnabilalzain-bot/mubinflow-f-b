import { NOT_SEATED_REASON } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { cancelOrder } from './orders.ts'

export const NOT_SEATED = NOT_SEATED_REASON

const ordersOf = (ctx: Ctx, about: { reservationId: string; orderId: string | null }) =>
  ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'open')
    .where((eb) =>
      eb.or([
        eb('reservationId', '=', about.reservationId),
        ...(about.orderId ? [eb('id', '=', about.orderId)] : []),
      ]),
    )
    .execute()

/** Somebody who has ordered has sat down: then it is not taken back. */
export async function assertNothingOrdered(
  ctx: Ctx,
  about: { reservationId: string; orderId: string | null },
): Promise<void> {
  for (const { id } of await ordersOf(ctx, about)) {
    const line = await ctx.tx
      .selectFrom('ordering.orderLine')
      .select('id')
      .where('orderId', '=', id)
      .where('state', '!=', 'removed')
      .executeTakeFirst()
    if (line) throw conflict('has_order', 'Something was ordered at this table already')
  }
}

/** Closes the empty order that was opened when the party was seated. */
export async function closeNotSeated(ctx: Ctx, reservationId: string): Promise<void> {
  if (!ctx.branchId) return
  await ctx.lock(`ordering.reservation:${reservationId}`)
  await assertNothingOrdered(ctx, { reservationId, orderId: null })
  for (const { id } of await ordersOf(ctx, { reservationId, orderId: null })) {
    await cancelOrder(ctx, id, { reason: NOT_SEATED, made: false })
  }
}
