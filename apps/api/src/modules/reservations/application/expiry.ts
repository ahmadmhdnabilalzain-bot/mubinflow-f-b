import type { Ctx } from '../../../platform/context.ts'
import { bookingMoney, checkBookingPayments } from '../../payments/index.ts'
import { lockBook, setStatus } from './booking.ts'

/** Why a booking ended that nobody cancelled. */
export const NOT_PAID = 'Not paid in time'

/** Money has arrived: the booking no longer runs out. */
export async function keepPaid(ctx: Ctx, id: string): Promise<void> {
  if (!ctx.branchId) return
  await lockBook(ctx)
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['depositFils', 'payBy'])
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row?.payBy) return
  const paid = (await bookingMoney(ctx, [id])).get(id) ?? 0
  if (paid < Number(row.depositFils)) return
  await ctx.tx.updateTable('reservations.reservation').set({ payBy: null }).where('id', '=', id).execute()
  await ctx.live('reservations', { id })
}

/** Bookings whose time to pay is over are let go, and the guest is told like of any cancellation. */
export async function letUnpaidGo(ctx: Ctx): Promise<void> {
  const due = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'branchId'])
    .where('status', '=', 'booked')
    .where('payBy', '<=', ctx.now.toISOString())
    .orderBy('branchId')
    .orderBy('id')
    .execute()
  for (const { id, branchId } of due) {
    const branch = ctx.inBranch(branchId)
    // The payment company is asked once more before anything is taken away.
    await checkBookingPayments(branch, id)
    await keepPaid(branch, id)
    const row = await branch.tx
      .selectFrom('reservations.reservation')
      .select(['status', 'payBy'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
    if (row.status === 'booked' && row.payBy) {
      await setStatus(branch, id, { action: 'cancel', reason: NOT_PAID, waiveFee: true })
    }
  }
}

/** The booking a bill belongs to: what it paid ahead is offered on that bill. */
export async function bookingsOfOrder(ctx: Ctx, orderId: string): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select('id')
    .where('orderId', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .execute()
  return rows.map((r) => r.id)
}
