import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { remainingSpend } from '../domain/rules.ts'
import { houseItems } from './house.ts'
import { saveSettings } from './settings.ts'
import { minimumAge, readSettings } from './shared.ts'
import { shortfall, spentOn } from './vip.ts'

/**
 * What ordinary bookings need from nights: the prices and taken tables of a night, and a minimum spend that is held
 * and charged exactly like that of a VIP table.
 */

export interface Night {
  eventId: string
  prices: Map<string, { minSpendFils: number; perPerson: boolean }>
  /** Tables the night's own list has given away. */
  taken: Set<string>
}

/** The published night of a date, if there is one. */
export async function nightOn(ctx: Ctx, date: string): Promise<Night | null> {
  const event = await ctx.tx
    .selectFrom('nightlife.event')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '=', date)
    .where('status', '=', 'published')
    .orderBy('doorsAt')
    .executeTakeFirst()
  if (!event) return null
  const prices = await ctx.tx
    .selectFrom('nightlife.tablePrice')
    .select(['tableId', 'minSpendFils', 'perPerson'])
    .where('eventId', '=', event.id)
    .execute()
  const taken = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select('tableId')
    .where('eventId', '=', event.id)
    .where('status', 'in', ['booked', 'seated'])
    .where('reservationId', 'is', null)
    .execute()
  return {
    eventId: event.id,
    prices: new Map(prices.map((p) => [p.tableId, p])),
    taken: new Set(taken.map((b) => b.tableId)),
  }
}

export const nightAge = (ctx: Ctx, date: string) => minimumAge(ctx, date)

/**
 * The dish a shortfall is charged as. A venue without nights has not made it yet: it is made when somebody of the
 * staff asks for a minimum spend, never by a guest's booking.
 */
export async function prepareShortfall(ctx: Ctx): Promise<void> {
  const settings = await readSettings(ctx)
  if (settings.shortfallItemId) return
  const { shortfall: item } = await houseItems(ctx)
  await saveSettings(ctx, { ...settings, shortfallItemId: item })
}

const linked = (ctx: Ctx, reservationId: string) =>
  ctx.tx
    .selectFrom('nightlife.vipBooking')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('reservationId', '=', reservationId)
    .forUpdate()
    .executeTakeFirst()

/**
 * Holds an ordinary booking to a minimum spend, or changes or ends it. A booking already seated keeps the bill it
 * has. Zero ends it.
 */
export async function holdToMinimum(
  ctx: Ctx,
  input: {
    reservationId: string
    minSpendFils: number
    tableId: string | null
    eventId: string | null
    name: string
    phone: string | null
    covers: number
  },
): Promise<void> {
  const before = await linked(ctx, input.reservationId)
  if (input.minSpendFils === 0 || !input.tableId) {
    if (before && before.status === 'booked') {
      await ctx.tx
        .updateTable('nightlife.vipBooking')
        .set({ status: 'cancelled' })
        .where('id', '=', before.id)
        .execute()
    }
    return
  }
  const values = {
    eventId: input.eventId,
    tableId: input.tableId,
    name: input.name,
    phone: input.phone,
    covers: Math.max(1, input.covers),
    minSpendFils: input.minSpendFils,
  }
  if (before) {
    await ctx.tx
      .updateTable('nightlife.vipBooking')
      .set({ ...values, status: before.status === 'cancelled' ? 'booked' : before.status })
      .where('id', '=', before.id)
      .execute()
    return
  }
  await ctx.tx
    .insertInto('nightlife.vipBooking')
    .values({
      // The same booking makes the same record on whichever server it is made.
      id: sql<string>`platform.stable_id('nightlife.vip_booking', ${input.reservationId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      reservationId: input.reservationId,
      createdAt: ctx.now.toISOString(),
      ...values,
    })
    .onConflict((c) => c.doNothing())
    .execute()
}

/** The party sat down and this is its bill. */
export async function bindMinimum(ctx: Ctx, reservationId: string, orderId: string): Promise<void> {
  const booking = await linked(ctx, reservationId)
  if (!booking || booking.status === 'cancelled' || booking.orderId) return
  await ctx.tx
    .updateTable('nightlife.vipBooking')
    .set({ status: 'seated', orderId })
    .where('id', '=', booking.id)
    .execute()
  await ctx.live('nightlife')
}

const ofOrder = (ctx: Ctx, orderId: string) =>
  ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['id', 'reservationId', 'minSpendFils', 'shortfall', 'status'])
    .where('branchId', '=', ctx.branch)
    .where('orderId', '=', orderId)
    .where('reservationId', 'is not', null)
    .executeTakeFirst()

export async function bookingSpend(ctx: Ctx, orderId: string) {
  const booking = await ofOrder(ctx, orderId)
  if (booking?.status !== 'seated' || booking.shortfall === 'waived') return null
  const spentFils = await spentOn(ctx, orderId)
  return {
    bookingId: booking.reservationId as string,
    minSpendFils: booking.minSpendFils,
    spentFils,
    remainingFils: remainingSpend(booking.minSpendFils, spentFils),
  }
}

export async function bookingShortfall(
  ctx: Ctx,
  orderId: string,
  action: 'charge' | 'waive',
  reason?: string,
) {
  const booking = await ofOrder(ctx, orderId)
  if (!booking) return { remainingFils: 0 }
  return shortfall(ctx, booking.id, action, reason)
}
