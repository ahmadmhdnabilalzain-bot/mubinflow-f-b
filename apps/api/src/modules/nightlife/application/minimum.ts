import type { TillMinimum } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { minimumSpend, remainingSpend } from '../domain/rules.ts'
import { readSettings, tonight } from './shared.ts'
import { shortfall, spentOn } from './vip.ts'

/*
 * A table's minimum spend is asked for where the money is taken: what is missing is charged, or a manager lets it go
 * and says why. Bookings that agreed to a minimum are held to it the same way.
 */

const seatedOn = (ctx: Ctx, orderId: string) =>
  ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['id', 'minSpendFils', 'shortfall'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .where('status', '=', 'seated')
    .executeTakeFirst()

export async function tillMinimum(ctx: Ctx, orderId: string): Promise<TillMinimum> {
  const booking = await seatedOn(ctx, orderId)
  if (!booking || booking.shortfall === 'waived') return null
  const spentFils = await spentOn(ctx, orderId)
  const remainingFils = remainingSpend(booking.minSpendFils, spentFils)
  return {
    minSpendFils: booking.minSpendFils,
    spentFils,
    remainingFils,
    mustSettle: remainingFils > 0 && (await readSettings(ctx)).shortfallRule === 'charge',
  }
}

/** Stops money for a table that is short of its minimum. */
export async function assertMinimumMet(ctx: Ctx, orderId: string): Promise<void> {
  const minimum = await tillMinimum(ctx, orderId)
  if (minimum?.mustSettle) {
    throw conflict('minimum_short', 'This table is below its minimum spend', {
      remainingFils: minimum.remainingFils,
    })
  }
}

export async function tillShortfall(
  ctx: Ctx,
  orderId: string,
  input: { action: 'charge' | 'waive'; reason?: string | undefined },
) {
  const booking = await seatedOn(ctx, orderId)
  if (!booking) return { remainingFils: 0 }
  // Letting it go at the till is a manager's, whatever the rule says.
  if (input.action === 'waive') await ctx.allow('nightlife.manage')
  return shortfall(ctx, booking.id, input.action, input.reason)
}

/** Somebody who left without paying still owes what was agreed: it goes on the bill first. */
export async function chargeIfShort(ctx: Ctx, orderId: string): Promise<void> {
  const booking = await seatedOn(ctx, orderId)
  if (booking && (await tillMinimum(ctx, orderId))?.mustSettle) await shortfall(ctx, booking.id, 'charge')
}

/** A tab opened on a table with a minimum spend tonight is held to it like any other party at that table. */
export async function holdTabToMinimum(
  ctx: Ctx,
  orderId: string,
  tableId: string,
  covers: number | undefined,
  name: string,
): Promise<void> {
  const event = await tonight(ctx)
  if (!event || (await seatedOn(ctx, orderId))) return
  await ctx.lock(`nightlife.table:${event.id}:${tableId}`)
  const price = await ctx.tx
    .selectFrom('nightlife.tablePrice')
    .select(['minSpendFils', 'perPerson'])
    .where('eventId', '=', event.id)
    .where('tableId', '=', tableId)
    .executeTakeFirst()
  if (!price) return
  const held = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['id', 'status'])
    .where('eventId', '=', event.id)
    .where('tableId', '=', tableId)
    .where('status', 'in', ['booked', 'seated'])
    .executeTakeFirst()
  // The people who booked the table have sat down and this is their bill.
  if (held) {
    if (held.status === 'booked') {
      await ctx.tx
        .updateTable('nightlife.vipBooking')
        .set({ status: 'seated', orderId })
        .where('id', '=', held.id)
        .execute()
    }
    return
  }
  if (price.perPerson && !covers) throw invalid('covers_needed', 'Say how many people are at the table')
  await ctx.tx
    .insertInto('nightlife.vipBooking')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId: event.id,
      tableId,
      name,
      covers: covers ?? 1,
      minSpendFils: minimumSpend(price, covers ?? 1),
      status: 'seated',
      orderId,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
}
