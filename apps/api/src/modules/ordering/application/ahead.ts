import { GuestLineInput, type GuestMenu } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { startOnlinePayment } from '../../payments/index.ts'
import { menuFor } from './guest/menu.ts'
import { checkAgainstMenu } from './guest/send.ts'
import { placeGuestOrder } from './guest-orders.ts'
import { releaseDueTickets, warnKitchen } from './kitchen.ts'
import { cancelOrder } from './orders.ts'
import { readSettings } from './settings.ts'
import { loadState, lockOrder } from './state.ts'
import { orderView } from './view.ts'

/**
 * What somebody orders with their booking and pays before they come. It is an order like any paid-first one: the
 * kitchen hears of it once the money is there, and in time for the moment it is wanted.
 */

/** The menu at a table, without what needs an ID seen: alcohol, shisha and age-limited things are ordered there. */
export async function aheadMenu(ctx: Ctx): Promise<GuestMenu> {
  const menu = await menuFor(ctx, 'table')
  const items = menu.items.filter((i) => !i.needsId && i.askStaff === null)
  const kept = new Set(items.map((i) => i.id))
  return {
    ...menu,
    items,
    sections: menu.sections
      .map((s) => ({ ...s, itemIds: s.itemIds.filter((id) => kept.has(id)) }))
      .filter((s) => s.itemIds.length > 0),
  }
}

export interface AheadOrderInput {
  lines: GuestLineInput[]
  readyAt: string
  /** Shown on the ticket: the guest and their table. */
  customerName: string
  phone: string | null
  allergic: Parameters<typeof placeGuestOrder>[1]['allergic']
  payBy: string
}

export async function placeAheadOrder(ctx: Ctx, input: AheadOrderInput) {
  checkAgainstMenu(
    await aheadMenu(ctx),
    input.lines.map((l) => GuestLineInput.parse(l)),
  )
  return placeGuestOrder(ctx, {
    channel: 'table_qr',
    lines: input.lines,
    dueAt: input.readyAt,
    customerName: input.customerName,
    phone: input.phone,
    ...(input.allergic ? { allergic: input.allergic } : {}),
    payBy: input.payBy,
  })
}

/** Opens the payment company's page for all of the order. */
export async function payAheadOrder(
  ctx: Ctx,
  orderId: string,
  returnPath: string,
  language: 'en' | 'ar',
): Promise<{ payUrl: string }> {
  const state = await loadState(ctx, await lockOrder(ctx, orderId))
  const check = state.checks.find((c) => c.openFils > 0 && c.shares.length > 0)
  if (!check) throw conflict('nothing_to_pay', 'There is nothing to pay')
  const { payUrl } = await startOnlinePayment(ctx, {
    purpose: 'check',
    checkId: check.row.id,
    reference: orderId,
    amountFils: check.openFils,
    tipFils: 0,
    returnPath,
    language,
  })
  return { payUrl }
}

export async function aheadOrder(ctx: Ctx, orderId: string) {
  const view = await orderView(ctx, orderId)
  const checks = view.checks
  const paid = view.status !== 'cancelled' && checks.some((c) => c.status === 'paid')
  return {
    number: view.number,
    state:
      view.status === 'cancelled' ? ('cancelled' as const) : paid ? ('paid' as const) : ('unpaid' as const),
    totalFils: view.totals.totalFils,
    readyAt: view.dueAt,
    lines: view.lines
      .filter((l) => l.state !== 'removed' && l.state !== 'cancelled')
      .map((l) => ({ name: l.name, nameAr: l.nameAr, qty: l.qty })),
  }
}

/** The guest is on the way or late: what is not being cooked yet waits for the new time. */
export async function moveAheadOrder(ctx: Ctx, orderId: string, readyAt: string): Promise<void> {
  await lockOrder(ctx, orderId)
  const { releaseLeadMinutes } = await readSettings(ctx)
  await ctx.tx.updateTable('ordering.guestOrder').set({ dueAt: readyAt }).where('id', '=', orderId).execute()
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({ releaseAt: new Date(Date.parse(readyAt) - releaseLeadMinutes * 60_000).toISOString() })
    .where('orderId', '=', orderId)
    .where('state', '=', 'held')
    .where('releaseAt', 'is not', null)
    .execute()
  await releaseDueTickets(ctx)
  await ctx.live('ordering', { id: orderId })
}

/**
 * The booking is off. What the kitchen has not started is taken away from it. Says whether something was already being
 * made, which only people can settle.
 */
export async function withdrawAheadOrder(ctx: Ctx, orderId: string): Promise<{ started: boolean }> {
  const order = await lockOrder(ctx, orderId)
  if (order.status === 'open') {
    // Not paid yet: nothing was made.
    await cancelOrder(ctx, orderId, { reason: 'Booking cancelled', made: false })
    return { started: false }
  }
  const tickets = await ctx.tx
    .selectFrom('ordering.ticket')
    .select(['id', 'state'])
    .where('orderId', '=', orderId)
    .execute()
  const held = tickets.filter((t) => t.state === 'held').map((t) => t.id)
  if (held.length > 0) {
    await ctx.tx.deleteFrom('ordering.ticketLine').where('ticketId', 'in', held).execute()
    await ctx.tx.deleteFrom('ordering.ticket').where('id', 'in', held).execute()
    await ctx.live('ordering', { id: orderId })
  }
  return { started: held.length < tickets.length }
}

/** An allergy told after ordering: written on the order, and the kitchen is warned about what it is making. */
export async function tellAheadAllergies(
  ctx: Ctx,
  orderId: string,
  allergies: readonly string[],
): Promise<void> {
  const order = await lockOrder(ctx, orderId)
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ allergies: [...new Set([...order.allergies, ...allergies])] })
    .where('id', '=', orderId)
    .execute()
  await warnKitchen(ctx, orderId)
  await ctx.live('ordering', { id: orderId })
}
