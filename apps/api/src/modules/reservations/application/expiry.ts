import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { moveAheadOrder } from '../../ordering/index.ts'
import { bookingMoney, checkBookingPayments } from '../../payments/index.ts'
import { toEvent } from '../infrastructure/mapping.ts'
import { getRow, lockBook, setStatus } from './booking.ts'
import { holdings } from './floor.ts'
import { keepMinimum } from './terms.ts'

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
  await ctx.tx
    .updateTable('reservations.reservation')
    .set({ payBy: null, beforeRaise: null })
    .where('id', '=', id)
    .execute()
  await ctx.live('reservations', { id })
}

interface Kept {
  businessDay: string
  startsAt: string
  durationMinutes: number
  partySize: number
  tableIds: string[]
  depositFils: number
  noShowFeeFils: number
  minSpendFils: number
  depositTerms: unknown
  spendTerms: unknown
}

/**
 * A raise that was not paid lapses: the booking is what it was, and what was paid for it stays as it was. Where the
 * table they had has gone to somebody since, they stay where they are and only the deadline goes.
 */
async function putBack(ctx: Ctx, id: string): Promise<void> {
  await lockBook(ctx)
  const row = await getRow(ctx, id)
  const { depositTerms, spendTerms, ...was } = row.beforeRaise as unknown as Kept
  const start = Date.parse(was.startsAt)
  const end = start + was.durationMinutes * 60_000
  const taken = (await holdings(ctx, start, end, id)).some(
    (other) => other.start < end && start < other.end && other.tableIds.some((t) => was.tableIds.includes(t)),
  )
  const after = await ctx.tx
    .updateTable('reservations.reservation')
    .set({
      payBy: null,
      beforeRaise: null,
      ...(taken || start <= ctx.now.getTime()
        ? {}
        : {
            ...was,
            depositTerms: depositTerms ? json(depositTerms) : null,
            spendTerms: spendTerms ? json(spendTerms) : null,
          }),
    })
    .where('id', '=', id)
    .returningAll()
    .executeTakeFirstOrThrow()
  await keepMinimum(ctx, after)
  if (after.aheadOrderId) await moveAheadOrder(ctx, after.aheadOrderId, after.startsAt)
  await ctx.audit('reservations.raise_lapsed', { entity: 'reservation', entityId: id })
  await ctx.emit('reservations.changed', toEvent(after))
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
      .select(['status', 'payBy', 'beforeRaise'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow()
    if (row.status === 'booked' && row.payBy && row.beforeRaise) {
      await putBack(branch, id)
    } else if (row.status === 'booked' && row.payBy) {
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

/** Whose each booking is and when, for whoever looks at the deposits held. */
export async function depositSubjects(
  ctx: Ctx,
  referenceIds: readonly string[],
): Promise<Map<string, { who: string; forAt: string }>> {
  if (referenceIds.length === 0) return new Map()
  const rows = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['id', 'name', 'startsAt'])
    .where('branchId', '=', ctx.branch)
    .where('id', 'in', [...referenceIds])
    .execute()
  return new Map(rows.map((r) => [r.id, { who: r.name, forAt: r.startsAt }]))
}
