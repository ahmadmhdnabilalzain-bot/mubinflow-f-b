import { addDays, businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { getBranch } from '../../identity/index.ts'
import { orderView } from '../../ordering/index.ts'
import { remainingSpend } from '../domain/rules.ts'
import { isNightVenue } from './shared.ts'
import { releaseTabHold } from './tabs.ts'
import { spentOn } from './vip.ts'

/** A bill settled after closing or the next morning belongs to the night it was served in. */
async function nightServed(
  ctx: Ctx,
  document: { orderId: string | null; businessDay: string },
): Promise<string> {
  if (!document.orderId) return document.businessDay
  const { openedAt } = await orderView(ctx, document.orderId)
  const { closingHour } = await getBranch(ctx, ctx.branch)
  const opened = businessDay(new Date(openedAt), closingHour)
  // Only the night just before: a pre-order taken days ahead belongs to the day it is sold.
  return opened === addDays(document.businessDay, -1) ? opened : document.businessDay
}

/** Keeps the night's takings for the profit of a night. Credit notes count the other way. */
export async function noteDocument(
  ctx: Ctx,
  document: {
    id: string
    orderId: string | null
    businessDay: string
    totals: { netFils: number; serviceChargeFils: number }
  },
  sign: 1 | -1,
): Promise<void> {
  if (!(await isNightVenue(ctx))) return
  await ctx.tx
    .insertInto('nightlife.nightSale')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      businessDate: await nightServed(ctx, document),
      documentId: document.id,
      netFils: sign * (document.totals.netFils + document.totals.serviceChargeFils),
    })
    // The same event may arrive twice.
    .onConflict((c) => c.columns(['companyId', 'documentId']).doNothing())
    .execute()
}

/** A cover or ticket bill is paid once every part of it is, or is gone when the bill was cancelled. */
async function noteDoorBill(ctx: Ctx, orderId: string, paid: boolean): Promise<void> {
  const bill = await ctx.tx
    .selectFrom('nightlife.doorBill')
    .select(['id', 'eventId', 'entryId'])
    .where('orderId', '=', orderId)
    .where('paidAt', 'is', null)
    .executeTakeFirst()
  if (!bill) return
  if (paid) {
    await ctx.tx
      .updateTable('nightlife.doorBill')
      .set({ paidAt: ctx.now.toISOString() })
      .where('id', '=', bill.id)
      .execute()
  } else {
    await ctx.tx.deleteFrom('nightlife.doorBill').where('id', '=', bill.id).execute()
    // A ticket a guest did not pay for gives its places back.
    if (bill.entryId) {
      await ctx.tx
        .updateTable('nightlife.listEntry')
        .set({ status: 'cancelled' })
        .where('id', '=', bill.entryId)
        .where('requestId', 'is not', null)
        .execute()
    }
  }
  await ctx.live('nightlife', { id: bill.eventId })
}

/** The party left: their tab is done with, the card is let go and the table booking is over. */
export async function noteOrderOver(ctx: Ctx, orderId: string, paid: boolean): Promise<void> {
  await noteDoorBill(ctx, orderId, paid)
  const tab = await ctx.tx
    .selectFrom('nightlife.tab')
    .select(['id', 'status'])
    .where('orderId', '=', orderId)
    .where('status', '=', 'open')
    .executeTakeFirst()
  if (tab) {
    await releaseTabHold(ctx, tab.id)
    await ctx.tx.updateTable('nightlife.tab').set({ status: 'closed' }).where('id', '=', tab.id).execute()
    await ctx.live('nightlife')
  }
  const booking = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .selectAll()
    .where('orderId', '=', orderId)
    .where('status', '=', 'seated')
    .executeTakeFirst()
  if (!booking) return
  await ctx.tx
    .updateTable('nightlife.vipBooking')
    .set({ status: 'closed' })
    .where('id', '=', booking.id)
    .execute()
  const view = await orderView(ctx, orderId)
  const missing = remainingSpend(booking.minSpendFils, await spentOn(ctx, orderId))
  if (missing > 0 && booking.shortfall !== 'waived' && view.status === 'closed') {
    await ctx.notify({
      kind: 'nightlife.shortfall',
      severity: 'warning',
      permission: 'nightlife.manage',
      params: { name: booking.name, amountFils: missing },
      link: '/pos/vip',
      dedupeKey: `nightlife.shortfall:${booking.id}`,
    })
  }
  await ctx.live('nightlife', { id: booking.eventId ?? undefined })
}

/** A ticket whose whole price was given back no longer opens the door. */
export async function voidRefunded(
  ctx: Ctx,
  note: { orderId: string | null; totals: { totalFils: number } },
): Promise<void> {
  if (!note.orderId) return
  const bill = await ctx.tx
    .selectFrom('nightlife.doorBill')
    .select(['entryId', 'eventId', 'amountFils'])
    .where('orderId', '=', note.orderId)
    .where('kind', '=', 'ticket')
    .executeTakeFirst()
  if (!bill?.entryId || note.totals.totalFils < bill.amountFils) return
  await ctx.tx
    .updateTable('nightlife.listEntry')
    .set({ status: 'cancelled' })
    .where('id', '=', bill.entryId)
    .execute()
  await ctx.live('nightlife', { id: bill.eventId })
}
