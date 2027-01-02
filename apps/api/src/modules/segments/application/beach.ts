import type { BeachDay, SpotBooking, SpotBookingInput, SpotInput } from '@mubinflow/contracts'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { itemIndex, sellableMenu } from '../../catalog/index.ts'
import { cancelOrder, checkForPayment, placeStaffOrder } from '../../ordering/index.ts'
import { HOTEL, requireVenue, tradingDay } from './venue.ts'

const BOOKING = [
  'id',
  'spotId',
  'day',
  'name',
  'phone',
  'persons',
  'menuItemId',
  'status',
  'paid',
  'checkId',
  'orderId',
] as const

const bookingRow = (ctx: Ctx, id: string) =>
  ctx.tx
    .selectFrom('segments.spotBooking')
    .select(BOOKING)
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

const findBooking = async (ctx: Ctx, id: string): Promise<SpotBooking | undefined> => {
  const row = await bookingRow(ctx, id)
  return row ? ((await withPassNames(ctx, [row]))[0] as unknown as SpotBooking) : undefined
}

/** Prices on today's menu, as a person at the counter would be charged. */
export async function counterPrices(ctx: Ctx, at?: Date): Promise<Map<string, number>> {
  const menu = await sellableMenu(ctx, { channel: 'counter', at })
  return new Map(menu.items.flatMap((i) => (i.priceFils === null ? [] : [[i.id, i.priceFils]])))
}

export async function beachDay(ctx: Ctx, wanted: string | undefined): Promise<BeachDay> {
  await requireVenue(ctx, HOTEL)
  const day = wanted ?? (await tradingDay(ctx))
  const prices = await counterPrices(ctx)
  const spots = await ctx.tx
    .selectFrom('segments.spot')
    .select(['id', 'name', 'kind', 'zone', 'col', 'row', 'menuItemId', 'active'])
    .where('branchId', '=', ctx.branch)
    .orderBy('row')
    .orderBy('col')
    .execute()
  const bookings = await ctx.tx
    .selectFrom('segments.spotBooking')
    .select(BOOKING)
    .where('branchId', '=', ctx.branch)
    .where('day', '=', day)
    .where('status', '<>', 'cancelled')
    .orderBy('name')
    .execute()
  return {
    day,
    spots: spots.map((s) => ({
      ...s,
      kind: s.kind as 'sunbed',
      priceFils: prices.get(s.menuItemId) ?? null,
    })),
    bookings: (await withPassNames(ctx, bookings)) as SpotBooking[],
  }
}

export async function saveSpot(ctx: Ctx, id: string, input: z.output<typeof SpotInput>) {
  await requireVenue(ctx, HOTEL)
  const values = { ...input, zone: input.zone || null }
  await ctx.tx
    .insertInto('segments.spot')
    .values({ id, companyId: ctx.companyId, branchId: ctx.branch, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values).where('segments.spot.branchId', '=', ctx.branch))
    .execute()
  await ctx.audit('segments.spot_saved', { entity: 'spot', entityId: id, details: { name: input.name } })
  await ctx.live('segments')
  return { ok: true as const }
}

/**
 * Books a sunbed or sells a day pass. It opens an ordinary bill, so the money, the invoice and the drawer are the
 * till's as for anything else. The same booking id again answers with the same booking.
 */
export async function bookSpot(
  ctx: Ctx,
  id: string,
  input: z.output<typeof SpotBookingInput>,
  online: { payBy: string } | null = null,
): Promise<SpotBooking> {
  await requireVenue(ctx, HOTEL)
  await ctx.lock(`segments.beach:${ctx.branch}:${input.day}`)
  const before = await findBooking(ctx, id)
  if (before) return before
  if (input.day < (await tradingDay(ctx))) throw invalid('day_past', 'This day is over')
  let menuItemId = input.menuItemId ?? null
  if (input.spotId) {
    const spot = await ctx.tx
      .selectFrom('segments.spot')
      .select('menuItemId')
      .where('id', '=', input.spotId)
      .where('branchId', '=', ctx.branch)
      .where('active', '=', true)
      .executeTakeFirst()
    if (!spot) throw notFound('Sunbed')
    const taken = await ctx.tx
      .selectFrom('segments.spotBooking')
      .select('id')
      .where('spotId', '=', input.spotId)
      .where('day', '=', input.day)
      .where('status', '<>', 'cancelled')
      .executeTakeFirst()
    if (taken) throw conflict('spot_taken', 'Somebody already has this sunbed that day')
    menuItemId = spot.menuItemId
  }
  if (!menuItemId) throw invalid('pass_needed', 'Choose the pass')
  // A sunbed or cabana is sold once. A pass is sold for each person.
  const qty = input.spotId ? 1000 : input.persons * 1000
  const order = await placeStaffOrder(ctx, {
    channel: online ? 'web' : 'counter',
    customerName: input.name,
    phone: input.phone,
    payBy: online?.payBy ?? null,
    lines: [{ menuItemId, qty }],
  })
  const check = order.checks[0]
  if (!check) throw new Error('The order has no check')
  await ctx.tx
    .insertInto('segments.spotBooking')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      spotId: input.spotId,
      day: input.day,
      name: input.name,
      phone: input.phone || null,
      persons: input.persons,
      menuItemId,
      orderId: order.id,
      checkId: check.id,
      createdAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('segments.spot_booked', {
    entity: 'spot_booking',
    entityId: id,
    details: { name: input.name, day: input.day, persons: input.persons },
  })
  await ctx.live('segments', { id })
  return (await findBooking(ctx, id)) as SpotBooking
}

/** A pass carries its item's name, so that the gate sees a child's from an adult's. */
export async function withPassNames<T extends { spotId: string | null; menuItemId: string | null }>(
  ctx: Ctx,
  rows: T[],
) {
  const names = rows.some((r) => !r.spotId) ? new Map((await itemIndex(ctx)).map((i) => [i.id, i])) : null
  return rows.map(({ menuItemId, ...row }) => {
    const item = row.spotId ? undefined : names?.get(menuItemId ?? '')
    return { ...row, passName: item?.name ?? null, passNameAr: item?.nameAr ?? null }
  })
}

async function moneyReturned(ctx: Ctx, bookingId: string): Promise<boolean> {
  const row = await ctx.tx
    .selectFrom('segments.spotBooking')
    .select(['checkId', 'returnedFils'])
    .where('id', '=', bookingId)
    .executeTakeFirstOrThrow()
  const check = row.checkId ? await checkForPayment(ctx, row.checkId) : null
  // Cash is rounded to 25 fils, so a bill given back in full can differ by less than that.
  return check !== null && row.returnedFils > 0 && row.returnedFils > check.totalFils - 25
}

export async function onBookingRefund(
  ctx: Ctx,
  refund: { purpose: string; referenceId: string; amountFils: number },
): Promise<void> {
  if (refund.purpose !== 'check') return
  await ctx.tx
    .updateTable('segments.spotBooking')
    .set((eb) => ({ returnedFils: eb('returnedFils', '+', refund.amountFils) }))
    .where('checkId', '=', refund.referenceId)
    .execute()
}

export async function setBookingStatus(ctx: Ctx, id: string, input: { status: 'arrived' | 'cancelled' }) {
  await requireVenue(ctx, HOTEL)
  const booking = await findBooking(ctx, id)
  if (!booking) throw notFound('Booking')
  await ctx.lock(`segments.beach:${ctx.branch}:${booking.day}`)
  const now = (await findBooking(ctx, id)) as SpotBooking
  if (now.status === input.status) return { ok: true as const }
  if (now.status === 'cancelled') throw conflict('booking_cancelled', 'This booking was cancelled')
  if (input.status === 'cancelled') {
    // Money taken is given back first, with a credit note, on the till.
    if (now.paid && !(await moneyReturned(ctx, id))) {
      throw conflict('refund_first', 'This is paid. Give the money back before cancelling')
    }
    // A bill that was paid and then given back is already closed.
    if (!now.paid) {
      await cancelOrder(ctx, now.orderId as string, { reason: 'Booking cancelled', made: false })
    }
  }
  await ctx.tx
    .updateTable('segments.spotBooking')
    .set({ status: input.status })
    .where('id', '=', id)
    .execute()
  await ctx.audit(`segments.booking_${input.status}`, { entity: 'spot_booking', entityId: id })
  await ctx.live('segments', { id })
  return { ok: true as const }
}

/**
 * What is sold only by booking: the items of this branch's sunbeds and cabanas, and the day passes it offers. Ordered
 * from a table code they would be charged and no place kept, so guest menus leave them off.
 */
export async function spotItemIds(ctx: Ctx): Promise<Set<string>> {
  const spots = await ctx.tx
    .selectFrom('segments.spot')
    .select('menuItemId')
    .where('branchId', '=', ctx.branch)
    .where('active', '=', true)
    .execute()
  const page = await ctx.tx
    .selectFrom('segments.beachPage')
    .select('passItemIds')
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  return new Set([...spots.map((s) => s.menuItemId), ...(page?.passItemIds ?? [])])
}
