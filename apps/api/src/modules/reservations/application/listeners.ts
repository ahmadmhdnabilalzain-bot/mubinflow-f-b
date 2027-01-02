import type { Ctx } from '../../../platform/context.ts'
import { type EventHandler, on, onArrival } from '../../../platform/module.ts'
import { runsThisBranch } from '../../../platform/responsibility.ts'
import { bindMinimum } from '../../nightlife/index.ts'
import { closeNotSeated, NOT_SEATED } from '../../ordering/index.ts'
import { undoBookingFee } from '../../payments/index.ts'
import { toEvent } from '../infrastructure/mapping.ts'
import { bringFoodBack, noteAheadPaid, refundAhead } from './ahead.ts'
import { getRow, settleArrival } from './booking.ts'
import { settleDeposit } from './deposits.ts'
import { keepPaid } from './expiry.ts'
import { WITHOUT_THE_PERSON } from './forgotten.ts'
import { settleRequest } from './requests.ts'
import { keepMinimum } from './terms.ts'
import { offerFreed } from './wanted.ts'

/** Parties sit down before their order is opened, or shortly after. A later party is not touched by an old order. */
const SEATED_AFTER_ORDER_MS = 60 * 60_000

/** Nobody of this booking sits at a table: it is still to come, or it was a seating that was taken back. */
async function notSeated(ctx: Ctx, reservationId: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('reservations.reservation')
    .select(['status', 'cancelReason'])
    .where('id', '=', reservationId)
    .executeTakeFirst()
  return row?.status === 'booked' || (row?.status === 'cancelled' && row.cancelReason === NOT_SEATED)
}

export const listeners: EventHandler[] = [
  on('reservations.cancelled', 'reservations.settle_cancelled', (ctx, e) =>
    settleDeposit(ctx, e.reservationId),
  ),
  on('reservations.cancelled', 'reservations.offer_freed', async (ctx, e) =>
    offerFreed(ctx, (await getRow(ctx, e.reservationId)).businessDay),
  ),
  on('reservations.no_show', 'reservations.offer_freed_no_show', async (ctx, e) =>
    offerFreed(ctx, (await getRow(ctx, e.reservationId)).businessDay),
  ),
  on('reservations.cancelled', 'reservations.refund_ahead', (ctx, e) => refundAhead(ctx, e.reservationId)),
  on('reservations.no_show', 'reservations.settle_no_show', (ctx, e) => settleDeposit(ctx, e.reservationId)),
  // Money that arrives for a booking that is already off goes the same way.
  on('payments.captured', 'reservations.late_deposit', async (ctx, payment) => {
    if (payment.purpose !== 'deposit') return
    await keepPaid(ctx, payment.referenceId)
    await settleDeposit(ctx, payment.referenceId)
  }),
  // A booking cancelled in the cloud for a branch with its own server: that server holds the money.
  onArrival(['reservations.reservation'], 'reservations.settle_arrived_deposits', async (ctx, event) => {
    const over = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['id', 'branchId'])
      .where('id', 'in', event.ids)
      .where('status', 'in', ['cancelled', 'no_show'])
      .execute()
    for (const { id, branchId } of over) await settleDeposit(ctx.inBranch(branchId), id)
  }),
  // Brought back in the cloud after the fee was kept here.
  onArrival(['reservations.reservation'], 'reservations.undo_arrived_fees', async (ctx, event) => {
    const back = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['id', 'branchId'])
      .where('id', 'in', event.ids)
      .where('status', '=', 'booked')
      .execute()
    for (const { id, branchId } of back) {
      const branch = ctx.inBranch(branchId)
      if (!(await runsThisBranch(branch))) continue
      await undoBookingFee(branch, id)
      await bringFoodBack(branch, id)
      // Unseated on the other server: the empty order opened here goes with it.
      await closeNotSeated(branch, { reservationId: id, orderId: null })
    }
  }),
  onArrival(['reservations.reservation'], 'reservations.settle_arrivals', async (ctx, event) => {
    const arrived = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['id', 'branchId'])
      .where('id', 'in', event.ids)
      .where('status', '=', 'booked')
      .where('startsAt', '>', ctx.now.toISOString())
      .orderBy('id')
      .execute()
    for (const [branchId, rows] of Map.groupBy(arrived, (r) => r.branchId)) {
      const branch = ctx.inBranch(branchId)
      if (!(await runsThisBranch(branch))) continue
      for (const { id } of rows) {
        await settleArrival(branch, id)
        await settleRequest(branch, id)
      }
    }
  }),

  // Written on the other server after the party sat down here: their order has to hear of it.
  onArrival(['reservations.reservation'], 'reservations.pass_on_notes', async (ctx, event) => {
    const here = await ctx.tx
      .selectFrom('reservations.reservation')
      .selectAll()
      .where('id', 'in', event.ids)
      .where('status', 'in', ['arrived', 'seated'])
      .orderBy('id')
      .execute()
    for (const row of here) {
      const branch = ctx.inBranch(row.branchId)
      if (await runsThisBranch(branch)) await branch.emit('reservations.noted', toEvent(row))
    }
  }),

  on('ordering.order_opened', 'reservations.table_in_use', async (ctx, event, meta) => {
    // The party was said not to be seated before its order had been opened: close it now.
    if (event.reservationId && (await notSeated(ctx, event.reservationId))) {
      await closeNotSeated(ctx, { reservationId: event.reservationId, orderId: event.orderId })
      return
    }
    if (event.tableIds.length === 0) return
    await ctx.tx
      .insertInto('reservations.occupancy')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: event.orderId,
        tableIds: event.tableIds,
        covers: event.covers,
        openedAt: meta.occurredAt,
      })
      .onConflict((c) => c.columns(['companyId', 'orderId']).doNothing())
      .execute()
    const party = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['id', 'tableIds'])
      .where('branchId', '=', ctx.branch)
      .where('status', 'in', ['arrived', 'seated'])
      .where('orderId', 'is', null)
      .orderBy('arrivedAt', 'desc')
      .execute()
    const mine = party.find((p) => p.tableIds.some((id) => event.tableIds.includes(id)))
    if (mine) {
      await ctx.tx
        .updateTable('reservations.reservation')
        .set({ orderId: event.orderId })
        .where('id', '=', mine.id)
        .execute()
      // The minimum it agreed to is now followed on this bill.
      await bindMinimum(ctx, mine.id, event.orderId)
    }
    await ctx.live('reservations')
  }),

  on('ordering.lines_sent', 'reservations.table_moved', async (ctx, event) => {
    if (event.tableIds.length === 0) return
    await ctx.tx
      .updateTable('reservations.occupancy')
      .set({ tableIds: event.tableIds })
      .where('orderId', '=', event.orderId)
      .execute()
  }),

  on('ordering.order_closed', 'reservations.ahead_paid', (ctx, event) =>
    noteAheadPaid(ctx, event.orderId, event.totalFils),
  ),
  on('ordering.order_closed', 'reservations.table_freed', async (ctx, event, meta) => {
    await ctx.tx
      .insertInto('reservations.occupancy')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: event.orderId,
        tableIds: event.tableIds,
        covers: event.covers,
        openedAt: event.openedAt,
        closedAt: meta.occurredAt,
      })
      .onConflict((c) =>
        c
          .columns(['companyId', 'orderId'])
          .doUpdateSet({ closedAt: meta.occurredAt, tableIds: event.tableIds }),
      )
      .execute()
    const seated = await ctx.tx
      .selectFrom('reservations.reservation')
      .select(['id', 'tableIds', 'orderId', 'seatedAt'])
      .where('branchId', '=', ctx.branch)
      .where('status', 'in', ['arrived', 'seated'])
      .forUpdate()
      .execute()
    const latest = Date.parse(event.openedAt) + SEATED_AFTER_ORDER_MS
    const gone = seated.filter(
      (r) =>
        r.orderId === event.orderId ||
        (!r.orderId &&
          r.seatedAt !== null &&
          Date.parse(r.seatedAt) <= Math.min(latest, Date.parse(meta.occurredAt)) &&
          r.tableIds.some((id) => event.tableIds.includes(id))),
    )
    if (gone.length > 0) {
      await ctx.tx
        .updateTable('reservations.reservation')
        .set({ status: 'left', leftAt: meta.occurredAt })
        .where(
          'id',
          'in',
          gone.map((r) => r.id),
        )
        .execute()
    }
    await ctx.live('reservations')
  }),

  on('ordering.order_cancelled', 'reservations.order_dropped', async (ctx, event, meta) => {
    await ctx.tx
      .updateTable('reservations.occupancy')
      .set({ closedAt: meta.occurredAt })
      .where('orderId', '=', event.orderId)
      .execute()
    // Closed from its own screen as never seated: the party goes back to what it was before.
    const unseated =
      event.reason === NOT_SEATED && ctx.branchId && (await runsThisBranch(ctx))
        ? await ctx.tx
            .selectFrom('reservations.reservation')
            .select(['id', 'source'])
            .where('orderId', '=', event.orderId)
            .where('status', 'in', ['arrived', 'seated'])
            .execute()
        : []
    await ctx.tx
      .updateTable('reservations.reservation')
      .set({ orderId: null })
      .where('orderId', '=', event.orderId)
      .execute()
    for (const { id, source } of unseated) {
      await ctx.tx
        .updateTable('reservations.reservation')
        .set({
          seatedAt: null,
          arrivedAt: null,
          ...(source === 'walk_in'
            ? { status: 'cancelled', cancelledAt: meta.occurredAt, cancelReason: NOT_SEATED }
            : { status: 'booked' }),
        })
        .where('id', '=', id)
        .execute()
      await keepMinimum(ctx, await getRow(ctx, id))
    }
    await ctx.live('reservations')
  }),

  on('guests.merged', 'reservations.guests_merged', async (ctx, event) => {
    await ctx.tx
      .updateTable('reservations.reservation')
      .set({ guestId: event.intoId })
      .where('guestId', '=', event.fromId)
      .execute()
  }),

  on('guests.erased', 'reservations.guest_erased', async (ctx, event) => {
    // Bookings under one of their numbers that joined no profile.
    const gone = new Set(event.phoneHashes ?? [])
    const unlinked = gone.size
      ? await ctx.tx
          .selectFrom('reservations.reservation')
          .select(['id', 'phone'])
          .where('guestId', 'is', null)
          .where('phone', 'is not', null)
          .execute()
      : []
    // The "tell me" list holds a name and a number too.
    if (gone.size) {
      const wanted = await ctx.tx.selectFrom('reservations.wanted').select(['id', 'phone']).execute()
      for (const row of wanted) {
        if (!gone.has(await ctx.keyedHash(`guests.erased_phone:${row.phone}`))) continue
        await ctx.tx.deleteFrom('reservations.wanted').where('id', '=', row.id).execute()
      }
    }
    const theirs: string[] = []
    for (const row of unlinked) {
      if (gone.has(await ctx.keyedHash(`guests.erased_phone:${row.phone}`))) theirs.push(row.id)
    }
    await ctx.tx
      .updateTable('reservations.reservation')
      .set(WITHOUT_THE_PERSON)
      .where((eb) =>
        eb.or([eb('guestId', '=', event.guestId), ...(theirs.length ? [eb('id', 'in', theirs)] : [])]),
      )
      .execute()
  }),
]
