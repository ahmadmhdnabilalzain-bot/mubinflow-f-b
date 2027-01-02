import type { TablePrice, VipBoard, VipBookingInput, VipTable } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { listTables } from '../../floor/index.ts'
import { openOrder, orderView } from '../../ordering/index.ts'
import { openDeposits, takeDeposit } from '../../payments/index.ts'
import { minimumSpend, remainingSpend, shortfallPrice } from '../domain/rules.ts'
import { knownPromoter } from './door.ts'
import { viewEvents } from './events.ts'
import { creditOnOrder, topUpLines } from './follow.ts'
import { guestPhone } from './privacy.ts'
import { addOpenPrice, eventRow, readSettings, tonight, tradingDay } from './shared.ts'

/** The night to look at: the one asked for, else tonight's, else the next one coming. */
async function chosenEvent(ctx: Ctx, eventId: string | undefined) {
  if (eventId) return eventRow(ctx, eventId)
  const now = await tonight(ctx)
  if (now) return now
  // Last night's tables that have not paid yet stay within reach.
  const unpaid = await ctx.tx
    .selectFrom('nightlife.vipBooking as b')
    .innerJoin('nightlife.event as e', 'e.id', 'b.eventId')
    .selectAll('e')
    .where('b.branchId', '=', ctx.branch)
    .where('b.status', '=', 'seated')
    .where('e.businessDate', '<', await tradingDay(ctx))
    .orderBy('e.businessDate', 'desc')
    .executeTakeFirst()
  if (unpaid) return unpaid
  return ctx.tx
    .selectFrom('nightlife.event')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('businessDate', '>=', await tradingDay(ctx))
    .where('status', '<>', 'cancelled')
    .orderBy('businessDate')
    .executeTakeFirst()
}

/** What a table has spent: its bill, and the entry credit that paid part of it. */
export const spentOn = async (ctx: Ctx, orderId: string | null) =>
  orderId
    ? (await orderView(ctx, orderId)).totals.totalFils + (await creditOnOrder(ctx, orderId)).totalFils
    : 0

export async function vipBoard(ctx: Ctx, eventId: string | undefined): Promise<VipBoard> {
  const rule = (await readSettings(ctx)).shortfallRule
  const row = await chosenEvent(ctx, eventId)
  if (!row) return { event: null, tables: [], rule }
  const [event] = await viewEvents(ctx, [row])
  const prices = await ctx.tx
    .selectFrom('nightlife.tablePrice')
    .selectAll()
    .where('eventId', '=', row.id)
    .execute()
  const bookings = await ctx.tx
    .selectFrom('nightlife.vipBooking as b')
    .leftJoin('nightlife.promoter as p', 'p.id', 'b.promoterId')
    .selectAll('b')
    .select('p.name as promoterName')
    .where('b.eventId', '=', row.id)
    .where('b.status', '<>', 'cancelled')
    .execute()
  const { shortfallItemId } = await readSettings(ctx)
  /** A top-up that shrank to nothing is not shown as charged. */
  const shown = async (booking: { shortfall: string; orderId: string | null; status: string }) => {
    if (booking.shortfall !== 'charged' || booking.status !== 'seated' || !booking.orderId) {
      return booking.shortfall
    }
    const lines = topUpLines(await orderView(ctx, booking.orderId), shortfallItemId)
    return lines.some((l) => l.unitPriceFils > 0) ? 'charged' : 'none'
  }
  const tables: VipTable[] = []
  for (const table of await listTables(ctx)) {
    const price = prices.find((p) => p.tableId === table.id)
    if (!price) continue
    const booking = bookings.find((b) => b.tableId === table.id)
    const spentFils = booking ? await spentOn(ctx, booking.orderId) : 0
    const [held] = booking?.depositPaymentId ? await openDeposits(ctx, booking.depositPaymentId) : []
    tables.push({
      tableId: table.id,
      name: table.name,
      minSpendFils: price.minSpendFils,
      perPerson: price.perPerson,
      booking: booking
        ? {
            id: booking.id,
            name: booking.name,
            phone: guestPhone(ctx, booking.phone),
            covers: booking.covers,
            promoter: booking.promoterName,
            status: booking.status as 'booked' | 'seated' | 'closed',
            orderId: booking.orderId,
            depositFils: Number(booking.depositFils),
            depositLeftFils: held?.leftFils ?? 0,
            minSpendFils: booking.minSpendFils,
            spentFils,
            remainingFils: remainingSpend(booking.minSpendFils, spentFils),
            shortfall: (await shown(booking)) as 'none' | 'charged' | 'waived',
          }
        : null,
    })
  }
  return { event: event ?? null, tables, rule }
}

export async function saveTablePrices(
  ctx: Ctx,
  eventId: string,
  prices: readonly TablePrice[],
): Promise<void> {
  const event = await eventRow(ctx, eventId, true)
  const known = new Set((await listTables(ctx)).map((t) => t.id))
  if (prices.some((p) => !known.has(p.tableId))) {
    throw invalid('unknown_table', 'This table is not in this branch')
  }
  for (const price of prices) {
    await ctx.tx
      .insertInto('nightlife.tablePrice')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        eventId,
        tableId: price.tableId,
        minSpendFils: price.minSpendFils,
        perPerson: price.perPerson,
      })
      .onConflict((c) =>
        c
          .columns(['companyId', 'eventId', 'tableId'])
          .doUpdateSet({ minSpendFils: price.minSpendFils, perPerson: price.perPerson }),
      )
      .execute()
  }
  const kept = prices.map((p) => p.tableId)
  let gone = ctx.tx.deleteFrom('nightlife.tablePrice').where('eventId', '=', eventId)
  if (kept.length > 0) gone = gone.where('tableId', 'not in', kept)
  await gone.execute()
  await ctx.audit('nightlife.table_prices', {
    entity: 'event',
    entityId: eventId,
    details: { name: event.name, tables: prices.length },
  })
  await ctx.live('nightlife', { id: eventId })
}

export async function bookTable(ctx: Ctx, input: z.output<typeof VipBookingInput>): Promise<string> {
  const event = await eventRow(ctx, input.eventId)
  if (event.status === 'cancelled') throw conflict('event_cancelled', 'This night was called off')
  await knownPromoter(ctx, input.promoterId)
  await ctx.lock(`nightlife.table:${input.eventId}:${input.tableId}`)
  const price = await ctx.tx
    .selectFrom('nightlife.tablePrice')
    .selectAll()
    .where('eventId', '=', input.eventId)
    .where('tableId', '=', input.tableId)
    .executeTakeFirst()
  if (!price) throw invalid('table_no_price', 'This table has no minimum spend for this night')
  const taken = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select('id')
    .where('eventId', '=', input.eventId)
    .where('tableId', '=', input.tableId)
    .where('status', 'in', ['booked', 'seated'])
    .executeTakeFirst()
  if (taken) throw conflict('table_booked', 'This table is already booked')
  const id = ctx.newId()
  await ctx.tx
    .insertInto('nightlife.vipBooking')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      eventId: input.eventId,
      tableId: input.tableId,
      name: input.name,
      phone: input.phone || null,
      covers: input.covers,
      promoterId: input.promoterId ?? null,
      minSpendFils: minimumSpend(price, input.covers),
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('nightlife.table_booked', {
    entity: 'booking',
    entityId: id,
    details: { name: input.name, covers: input.covers },
  })
  await ctx.live('nightlife', { id: input.eventId })
  return id
}

async function lockBooking(ctx: Ctx, id: string) {
  const row = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .selectAll()
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw notFound('Booking')
  return row
}

export async function takeBookingDeposit(
  ctx: Ctx,
  id: string,
  input: { paymentId: string; method: 'cash' | 'card' | 'bank_transfer'; amountFils: number },
): Promise<void> {
  ctx.require('payments.take')
  const booking = await lockBooking(ctx, id)
  if (booking.depositPaymentId === input.paymentId) return
  if (booking.status !== 'booked' && booking.status !== 'seated') {
    throw conflict('booking_over', 'This booking is over')
  }
  if (booking.depositPaymentId) throw conflict('deposit_already', 'This booking already has a deposit')
  const table = (await listTables(ctx)).find((t) => t.id === booking.tableId)
  await takeDeposit(ctx, {
    ...input,
    detail: `VIP ${table?.name ?? ''} ${booking.name}`.slice(0, 120),
    // The booking is what the deposit is for: see the module's index.
    reservationId: booking.id,
  })
  await ctx.tx
    .updateTable('nightlife.vipBooking')
    .set({ depositPaymentId: input.paymentId, depositFils: input.amountFils })
    .where('id', '=', id)
    .execute()
  await ctx.live('nightlife', { id: booking.eventId ?? undefined })
}

/** The bookings a table's bill belongs to: their deposits are offered on it. */
export async function bookingsOfOrder(ctx: Ctx, orderId: string): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select('id')
    .where('orderId', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .execute()
  return rows.map((r) => r.id)
}

export async function seatBooking(ctx: Ctx, id: string): Promise<string> {
  const booking = await lockBooking(ctx, id)
  if (booking.orderId && booking.status === 'seated') return booking.orderId
  if (booking.status !== 'booked') throw conflict('booking_over', 'This booking is over')
  const { order } = await openOrder(ctx, {
    channel: 'waiter',
    tableIds: [booking.tableId],
    covers: booking.covers,
    customerName: booking.name,
    phone: booking.phone,
  })
  await ctx.tx
    .updateTable('nightlife.vipBooking')
    .set({ status: 'seated', orderId: order.id })
    .where('id', '=', id)
    .execute()
  await ctx.live('nightlife', { id: booking.eventId ?? undefined })
  return order.id
}

export async function cancelBooking(ctx: Ctx, id: string): Promise<void> {
  const booking = await lockBooking(ctx, id)
  if (booking.status !== 'booked') throw conflict('booking_over', 'This booking is over')
  await ctx.tx.updateTable('nightlife.vipBooking').set({ status: 'cancelled' }).where('id', '=', id).execute()
  await ctx.audit('nightlife.booking_cancelled', {
    entity: 'booking',
    entityId: id,
    details: { name: booking.name },
  })
  await ctx.live('nightlife', { id: booking.eventId ?? undefined })
}

export async function shortfall(ctx: Ctx, id: string, action: 'charge' | 'waive', reason?: string) {
  const booking = await lockBooking(ctx, id)
  if (booking.status !== 'seated' || !booking.orderId) {
    throw conflict('booking_over', 'This booking is over')
  }
  const view = await orderView(ctx, booking.orderId)
  const remaining = remainingSpend(booking.minSpendFils, await spentOn(ctx, booking.orderId))
  if (remaining === 0) throw conflict('minimum_reached', 'The minimum is already reached')
  const settings = await readSettings(ctx)
  if (action === 'waive') {
    if (!reason) throw invalid('reason_needed', 'Say why it is let go')
    // The owner's rule: where the shortfall is charged, letting it go needs a manager.
    if (settings.shortfallRule === 'charge') await ctx.allow('nightlife.manage')
    await ctx.tx
      .updateTable('nightlife.vipBooking')
      .set({ shortfall: 'waived' })
      .where('id', '=', id)
      .execute()
  } else {
    if (!settings.shortfallItemId) {
      throw invalid('no_shortfall_item', 'Choose the menu item for a minimum spend shortfall first')
    }
    const lines = view.lines.filter((l) => l.state === 'sent' || l.state === 'draft')
    const price = shortfallPrice(
      remaining,
      view.totals.totalFils,
      lines.reduce((s, l) => s + l.amountFils, 0),
    )
    await addOpenPrice(ctx, booking.orderId, settings.shortfallItemId, 1, price)
    await ctx.tx
      .updateTable('nightlife.vipBooking')
      .set({ shortfall: 'charged' })
      .where('id', '=', id)
      .execute()
  }
  await ctx.audit(`nightlife.shortfall_${action}`, {
    entity: 'booking',
    entityId: id,
    details: { name: booking.name, amountFils: remaining, ...(reason ? { reason } : {}) },
  })
  await ctx.live('nightlife', { id: booking.eventId ?? undefined })
  return { remainingFils: remainingSpend(booking.minSpendFils, await spentOn(ctx, booking.orderId)) }
}

export async function spendMeter(ctx: Ctx, orderId: string) {
  const booking = await ctx.tx
    .selectFrom('nightlife.vipBooking')
    .select(['minSpendFils', 'shortfall'])
    .where('orderId', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .where('status', '=', 'seated')
    .executeTakeFirst()
  if (!booking || booking.shortfall === 'waived') return null
  const spentFils = await spentOn(ctx, orderId)
  return {
    minSpendFils: booking.minSpendFils,
    spentFils,
    remainingFils: remainingSpend(booking.minSpendFils, spentFils),
  }
}
