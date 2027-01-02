/**
 * What the channels module needs from ordering: orders that come from a delivery app, priced as the app priced them,
 * and the orders with an address that own drivers take out.
 */
import { type EventPayload, OrderLineInput, type OrderLineRequest } from '@mubinflow/contracts'
import { applyRate, type FeeProfile } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid } from '../../../platform/errors.ts'
import { sendLines, serveOrder, soldItems } from './kitchen.ts'
import { insertLines, linesById, priceLines, voidSent } from './lines.ts'
import { closeEmpty, openOrder } from './orders.ts'
import { touched } from './shared.ts'
import { loadState, loadStates, lockOpenOrder, lockOrder, optionsOf, partsOf, sumTotals } from './state.ts'

export interface AppOrderInput {
  /** The app's name, put on the discount and the lines. */
  appName: string
  lines: (OrderLineRequest & {
    /** What one portion cost the guest on the app, options and set choices included. All charges are inside. */
    unitPriceFils: number
  })[]
  /** The part of the guest's discount the restaurant pays for. */
  discountFils?: number
  customerName?: string | null
  phone?: string | null
  address?: string | null
  note?: string | null
}

export interface AppOrderPlaced {
  orderId: string
  orderNumber: number
  checkId: string
  totalFils: number
}

/** Opens an order on the aggregator channel and sends it to the kitchen at once. */
export async function placeAppOrder(ctx: Ctx, input: AppOrderInput): Promise<AppOrderPlaced> {
  if (input.lines.length === 0) throw invalid('nothing_ordered', 'Nothing was chosen')
  const { order: opened } = await openOrder(ctx, {
    channel: 'aggregator',
    customerName: input.customerName,
    phone: input.phone,
    address: input.address,
    note: input.note,
  })
  // The app's guest paid one price with everything in it: nothing is added on top of it.
  const profile = opened.feeProfile as FeeProfile
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ feeProfile: json({ ...profile, serviceChargeBp: 0, priceBasis: 'all_inclusive' }) })
    .where('id', '=', opened.id)
    .execute()
  let order = await lockOpenOrder(ctx, opened.id)
  const parsed = input.lines.map((l) => OrderLineInput.parse(l))
  const { lines } = await priceLines(ctx, order, parsed, { channel: 'aggregator' })
  const ids = await insertLines(ctx, order, lines, 'draft', input.appName)
  const stored = await linesById(ctx, ids)
  for (const [i, id] of ids.entries()) {
    const line = stored.find((l) => l.id === id)
    const unit = input.lines[i]?.unitPriceFils
    if (!line || unit === undefined) continue
    const free = <T extends { priceFils: number }>(list: T[]) => list.map((o) => ({ ...o, priceFils: 0 }))
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({
        unitPriceFils: unit,
        grossFils: applyRate(unit, line.qty * 10),
        options: json(free(optionsOf(line))),
        parts: json(partsOf(line).map((p) => ({ ...p, surchargeFils: 0, options: free(p.options) }))),
      })
      .where('id', '=', id)
      .execute()
  }
  if (input.discountFils) {
    await ctx.tx
      .insertInto('ordering.discount')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId: order.id,
        lineId: null,
        kind: 'amount',
        value: input.discountFils,
        reason: input.appName,
        givenBy: input.appName,
      })
      .execute()
  }
  order = await lockOpenOrder(ctx, order.id)
  await sendLines(ctx, order, await linesById(ctx, ids))
  await touched(ctx, order.id)
  const state = await loadState(ctx, order)
  const check = state.checks.find((c) => c.row.rest)
  if (!check) throw new Error('An app order without a check')
  return {
    orderId: order.id,
    orderNumber: order.number,
    checkId: check.row.id,
    totalFils: check.totals.totalFils,
  }
}

export interface OrderProgress {
  status: 'open' | 'closed' | 'cancelled'
  /** Somebody in the kitchen has started on it. */
  started: boolean
  /** Every ticket is finished. False when nothing needed making. */
  ready: boolean
  /** Everything made for it has left the kitchen. */
  gone: boolean
}

export async function orderProgress(ctx: Ctx, orderId: string): Promise<OrderProgress | null> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('status')
    .where('id', '=', orderId)
    .executeTakeFirst()
  if (!order) return null
  const tickets = await ctx.tx
    .selectFrom('ordering.ticket')
    .select('state')
    .where('orderId', '=', orderId)
    .execute()
  return {
    status: order.status as OrderProgress['status'],
    started: tickets.some((t) => t.state !== 'new' && t.state !== 'held'),
    ready: tickets.length > 0 && tickets.every((t) => t.state === 'ready' || t.state === 'served'),
    gone: tickets.length > 0 && tickets.every((t) => t.state === 'served'),
  }
}

export interface DeliveryOrder {
  id: string
  number: number
  status: 'open' | 'closed'
  channel: string
  guestId: string | null
  customerName: string | null
  phone: string | null
  address: string
  dueAt: string | null
  totalFils: number
  /** What the guest has not paid yet. */
  openFils: number
  /** The check that takes the money, while something is open. */
  checkId: string | null
  ready: boolean
  /** Its food has left: nobody is waiting to take it anywhere. */
  gone: boolean
  /** The sale without VAT. */
  netFils: number
  /** What was ordered, for working out what the food cost. */
  sold: EventPayload<'ordering.lines_sent'>['lines']
}

/** Orders with an address to take them to, whoever took them: of this business day, or still open. */
export async function deliveryOrders(
  ctx: Ctx,
  input: { businessDay: string; ids?: readonly string[] },
): Promise<DeliveryOrder[]> {
  let query = ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('branchId', '=', ctx.branch)
    .where('address', 'is not', null)
    .where('status', '<>', 'cancelled')
    // Nobody drives a practice order anywhere.
    .where('practice', '=', false)
  query = input.ids
    ? query.where('id', 'in', [...input.ids])
    : query.where((eb) => eb.or([eb('status', '=', 'open'), eb('businessDay', '=', input.businessDay)]))
  const states = await loadStates(ctx, await query.orderBy('openedAt').execute())
  return Promise.all(
    states
      .filter((s) => s.lines.some((l) => l.state !== 'removed' && l.state !== 'cancelled'))
      .map(async ({ order, checks, lines }) => {
        const open = checks.filter((c) => c.row.status === 'open' && c.shares.length > 0)
        const progress = await orderProgress(ctx, order.id)
        return {
          id: order.id,
          number: order.number,
          status: order.status as 'open' | 'closed',
          channel: order.channel,
          guestId: order.guestId,
          customerName: order.customerName,
          phone: order.phone,
          address: order.address as string,
          dueAt: order.dueAt,
          totalFils: sumTotals(checks).totalFils,
          netFils: sumTotals(checks).netFils,
          sold: lines.filter((l) => l.state !== 'removed' && l.state !== 'cancelled').flatMap(soldItems),
          openFils: open.reduce((s, c) => s + c.openFils, 0),
          checkId: open[0]?.row.id ?? null,
          ready: progress?.ready ?? false,
          gone: progress?.gone ?? false,
        }
      }),
  )
}

/** The rider or driver took the food: what is ready leaves the kitchen screens. */
export async function handOverFood(ctx: Ctx, orderId: string): Promise<void> {
  await serveOrder(ctx, await lockOrder(ctx, orderId))
}

/**
 * An app order cancelled after its sale was written: the credit note takes the money back, and nothing of it is cooked,
 * packed or carried any more. What was made stays used up.
 */
export async function dropAppOrder(ctx: Ctx, orderId: string, reason: string): Promise<void> {
  const order = await lockOrder(ctx, orderId)
  if (order.status === 'cancelled') return
  const sent = (await loadState(ctx, order)).lines.filter((l) => l.state === 'sent')
  await voidSent(ctx, order, sent, { reason, made: true })
  await closeEmpty(ctx, order, reason)
  await touched(ctx, orderId)
}

/** The dishes of an order the kitchen has not finished, as its screens name them. */
export async function stillCooking(ctx: Ctx, orderId: string): Promise<string[]> {
  const rows = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .select('l.name')
    .where('t.orderId', '=', orderId)
    .where('t.state', 'not in', ['ready', 'served'])
    .where('l.readyAt', 'is', null)
    .where('l.cancelledAt', 'is', null)
    .orderBy('l.position')
    .execute()
  return rows.map((r) => r.name)
}
