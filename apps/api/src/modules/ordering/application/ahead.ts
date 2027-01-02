import { GuestLineInput, type GuestMenu } from '@mubinflow/contracts'
import { SERVING } from '@mubinflow/uae-rules'
import type { Ctx } from '../../../platform/context.ts'
import { conflict } from '../../../platform/errors.ts'
import { recordIdCheck } from '../../compliance/index.ts'
import { startOnlinePayment } from '../../payments/index.ts'
import { nextFreeTime, pace } from '../domain/guest.ts'
import { menuFor } from './guest/menu.ts'
import { checkAgainstMenu } from './guest/send.ts'
import { shopSettings } from './guest/shop.ts'
import { placeGuestOrder } from './guest-orders.ts'
import { ageAsked } from './id-check.ts'
import { releaseDueTickets, sendLines, soldItems, warnKitchen } from './kitchen.ts'
import { cancelOrder } from './orders.ts'
import { kitchenFull } from './pace.ts'
import { announce } from './practice.ts'
import { readSettings } from './settings.ts'
import { about, tableIdsOf } from './shared.ts'
import { loadState, lockOrder, type OrderRow } from './state.ts'
import { orderView } from './view.ts'

const LEAST_NOTICE_MINUTES = 20

/**
 * What somebody orders with their booking and pays before they come. It is an order like any paid-first one: the
 * kitchen hears of it once the money is there, and in time for the moment it is wanted.
 */

/** What the booking may have ahead beyond food: decided by whoever knows the venue's yes, the table and the licence. */
export interface AheadAllows {
  alcohol: boolean
  shisha: boolean
}

/**
 * The menu at a table for the moment the food is wanted. Alcohol and shisha only where allowed; other age-limited
 * things and what needs a person are ordered at the table.
 */
export async function aheadMenu(ctx: Ctx, allows: AheadAllows): Promise<GuestMenu> {
  const menu = await menuFor(ctx, 'table', undefined, allows.alcohol)
  const items = menu.items.flatMap((i) => {
    const alcohol = i.containsAlcohol || i.type === 'alcohol'
    const shisha = i.type === 'shisha'
    if (i.needsId && !(alcohol && allows.alcohol) && !(shisha && allows.shisha)) return []
    // Not sold at this hour says nothing about the hour it is wanted, which is checked when ordering.
    if (i.askStaff === 'by_weight' || (i.askStaff === 'not_now' && !alcohol && !shisha)) return []
    return [{ ...i, askStaff: null }]
  })
  const kept = new Set(items.map((i) => i.id))
  return {
    ...menu,
    items,
    sections: menu.sections
      .map((s) => ({ ...s, itemIds: s.itemIds.filter((id) => kept.has(id)) }))
      .filter((s) => s.itemIds.length > 0),
  }
}

/** The youngest anybody may be for what was chosen, or null. */
export function ageOfChoice(menu: GuestMenu, lines: readonly GuestLineInput[]): number | null {
  const ids = lines.flatMap((l) => [l.menuItemId, ...(l.choices ?? []).map((c) => c.menuItemId)])
  const ages = ids.flatMap((id) => {
    const item = menu.items.find((i) => i.id === id)
    if (!item?.needsId) return []
    return item.minAge ?? (item.type === 'shisha' ? SERVING.shisha.minAge : SERVING.alcohol.minAge)
  })
  return ages.length ? Math.max(...ages) : null
}

/** How long the kitchen needs today: longer while it is full or the venue says it is busy. */
export async function aheadTiming(ctx: Ctx) {
  const shop = await shopSettings(ctx)
  const { leadMinutes, perQuarter } = pace(shop, shop.busy || (await kitchenFull(ctx)))
  return { noticeMinutes: Math.max(LEAST_NOTICE_MINUTES, leadMinutes), perQuarter }
}

/** Refuses a quarter of an hour the kitchen already has enough orders for. */
async function checkRoom(ctx: Ctx, readyAt: string): Promise<void> {
  const { perQuarter } = await aheadTiming(ctx)
  if (perQuarter === null) return
  await ctx.lock(`ordering.shop_slots:${ctx.branch}`)
  const due = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('dueAt')
    .where('branchId', '=', ctx.branch)
    .where('status', '!=', 'cancelled')
    .where('dueAt', 'is not', null)
    .where('dueAt', '>=', new Date(Date.parse(readyAt) - 3_600_000).toISOString())
    .execute()
  const wanted = Date.parse(readyAt)
  const free = nextFreeTime(
    due.map((o) => Date.parse(o.dueAt as string)),
    wanted,
    perQuarter,
  )
  if (free !== wanted) {
    throw conflict('slot_full', 'The kitchen is full at that time', {
      ...(free === null ? {} : { at: new Date(free).toISOString() }),
    })
  }
}

/** Staff saw the ID at the table: it is written in the log, and what waited for it is made now. */
export async function aheadIdSeen(
  ctx: Ctx,
  orderId: string,
  document: 'emirates_id' | 'passport' | 'driving_licence' | 'gcc_id',
): Promise<void> {
  const order = await lockOrder(ctx, orderId)
  const lines = (await loadState(ctx, order)).lines.filter((l) => l.state === 'sent')
  const asked = lines.flatMap((l) => ageAsked(l) ?? []).toSorted((a, b) => b.minAge - a.minAge)
  const most = asked[0]
  if (!most) throw conflict('nothing_held', 'Nothing is being held')
  for (const kind of new Set(asked.map((a) => a.kind))) {
    await recordIdCheck(ctx, { kind, outcome: 'passed', document, orderRef: `#${order.number}` })
  }
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ idCheckedAge: most.minAge, idCheckedBy: ctx.actor.name })
    .where('id', '=', orderId)
    .execute()
  await ctx.tx
    .updateTable('ordering.ticket')
    .set({ state: 'new', firedAt: ctx.now.toISOString() })
    .where('orderId', '=', orderId)
    .where('state', '=', 'held')
    .where('releaseAt', 'is', null)
    .execute()
  await ctx.audit('ordering.id_checked', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, by: ctx.actor.name },
  })
  await ctx.live('ordering', { id: orderId })
}

/** What the venue cannot serve is taken off the tickets the kitchen has not started. */
export async function dropAheadLines(ctx: Ctx, orderId: string, lineIds: string[]): Promise<void> {
  await giveUpLines(ctx, await lockOrder(ctx, orderId), lineIds, 'The venue cannot serve it')
}

/** The reason on lines given up with their booking: these, and only these, come back with it. */
const GIVEN_UP_WITH_BOOKING = 'Booking cancelled'

/**
 * The party is coming after all: what was given up with the booking goes to the kitchen again, on new tickets, and
 * stock takes it again. What the venue said it cannot serve stays off. Run twice, it does nothing the second time.
 * Returns false when there is nothing to bring back.
 */
export async function restoreAheadOrder(ctx: Ctx, orderId: string): Promise<boolean> {
  const order = await lockOrder(ctx, orderId)
  const lines = await ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', order.id)
    .where('state', '=', 'sent')
    .where('cancelReason', '=', GIVEN_UP_WITH_BOOKING)
    .orderBy('position')
    .execute()
  if (lines.length === 0) return false
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ cancelReason: null, cancelledBy: null, made: null })
    .where(
      'id',
      'in',
      lines.map((l) => l.id),
    )
    .execute()
  await sendLines(ctx, order, lines, { paid: true })
  const tables = await tableIdsOf(ctx, order.id)
  for (const line of lines) {
    for (const item of soldItems(line)) {
      await announce(ctx, order, 'ordering.line_restored', { ...about(order, tables), line: item })
    }
  }
  await ctx.audit('ordering.ahead_restored', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, lines: lines.length },
  })
  await ctx.live('ordering', { id: order.id })
  return true
}

/**
 * Lines of a paid order that will not be served. The money is the credit note's business; here the kitchen is told and
 * stock hears whether anybody had cooked them. What nobody started goes back to the shelf, what was started is waste.
 * `started` says whether the kitchen already had something on its screen.
 */
async function giveUpLines(
  ctx: Ctx,
  order: OrderRow,
  lineIds: readonly string[] | null,
  reason: string,
): Promise<{ started: boolean }> {
  let query = ctx.tx
    .selectFrom('ordering.orderLine')
    .selectAll()
    .where('orderId', '=', order.id)
    .where('state', 'not in', ['removed', 'cancelled', 'draft', 'pending'])
    // Given up once already: marked, though the line itself stays on the paid bill.
    .where('cancelReason', 'is', null)
  if (lineIds) query = query.where('id', 'in', [...lineIds])
  const lines = await query.orderBy('position').execute()
  if (lines.length === 0) return { started: false }
  const ids = lines.map((l) => l.id)
  const onTickets = await ctx.tx
    .selectFrom('ordering.ticketLine as l')
    .innerJoin('ordering.ticket as t', 't.id', 'l.ticketId')
    .select(['l.id', 'l.lineId', 'l.ticketId', 't.state'])
    .where('l.lineId', 'in', ids)
    .execute()
  const now = ctx.now.toISOString()
  const held = onTickets.filter((t) => t.state === 'held')
  const seen = onTickets.filter((t) => t.state !== 'held')
  // Nobody has seen a held ticket, so nothing of it is left to show.
  if (held.length > 0) {
    await ctx.tx
      .deleteFrom('ordering.ticketLine')
      .where(
        'id',
        'in',
        held.map((t) => t.id),
      )
      .execute()
    for (const id of new Set(held.map((t) => t.ticketId))) {
      await ctx.tx
        .deleteFrom('ordering.ticket')
        .where('id', '=', id)
        .where((eb) =>
          eb.not(
            eb.exists(eb.selectFrom('ordering.ticketLine as l').select('l.id').where('l.ticketId', '=', id)),
          ),
        )
        .execute()
    }
  }
  // What the kitchen has in front of it stays there, marked as cancelled.
  if (seen.length > 0) {
    await ctx.tx
      .updateTable('ordering.ticketLine')
      .set({ cancelledAt: now })
      .where(
        'id',
        'in',
        seen.map((t) => t.id),
      )
      .execute()
  }
  const cooked = new Set(seen.filter((t) => t.state !== 'new').map((t) => t.lineId))
  const tables = await tableIdsOf(ctx, order.id)
  for (const line of lines) {
    const made = cooked.has(line.id)
    await ctx.tx
      .updateTable('ordering.orderLine')
      .set({ cancelReason: reason, cancelledBy: ctx.actor.name, made })
      .where('id', '=', line.id)
      .execute()
    for (const item of soldItems(line)) {
      await announce(ctx, order, 'ordering.line_voided', {
        ...about(order, tables),
        line: item,
        made,
        thrownAway: made,
        reason,
        // No money moves here.
        valueFils: 0,
        byName: ctx.actor.name,
        mistake: false,
        name: line.name,
        nameAr: line.nameAr,
        afterBill: false,
      })
    }
  }
  await ctx.audit('ordering.ahead_given_up', {
    entity: 'order',
    entityId: order.id,
    details: { number: order.number, reason, lines: lines.length, cooked: cooked.size },
  })
  await ctx.live('ordering', { id: order.id })
  return { started: seen.length > 0 }
}

export interface AheadOrderInput {
  lines: GuestLineInput[]
  readyAt: string
  /** Shown on the ticket: the guest and their table. */
  customerName: string
  phone: string | null
  allergic: Parameters<typeof placeGuestOrder>[1]['allergic']
  payBy: string
  allows: AheadAllows
  /** To be on the table as the fast is broken: `readyAt` is then Maghrib. */
  atMaghrib?: boolean | undefined
}

export async function placeAheadOrder(ctx: Ctx, input: AheadOrderInput) {
  checkAgainstMenu(
    await aheadMenu(ctx, input.allows),
    input.lines.map((l) => GuestLineInput.parse(l)),
  )
  // Everybody breaks the fast in the same minute, so the quarter-hour limit of the online shop does not hold.
  if (!input.atMaghrib) await checkRoom(ctx, input.readyAt)
  const made = await placeGuestOrder(ctx, {
    idAtTable: true,
    channel: 'table_qr',
    lines: input.lines,
    dueAt: input.readyAt,
    customerName: input.customerName,
    phone: input.phone,
    ...(input.allergic ? { allergic: input.allergic } : {}),
    payBy: input.payBy,
  })
  if (input.atMaghrib) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ atMaghrib: true })
      .where('id', '=', made.orderId)
      .execute()
  }
  return made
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
    invoiceId: checks.find((c) => c.invoiceId)?.invoiceId ?? null,
    lines: view.lines
      .filter((l) => l.state !== 'removed' && l.state !== 'cancelled')
      .map((l) => ({
        id: l.id,
        name: l.name,
        nameAr: l.nameAr,
        qty: l.qty,
        amountFils: checks
          .flatMap((c) => c.lines)
          .filter((share) => share.lineId === l.id)
          .reduce((sum, share) => sum + share.amountFils, 0),
      })),
  }
}

/** The guest is on the way or late: what is not being cooked yet waits for the new time. */
export async function moveAheadOrder(
  ctx: Ctx,
  orderId: string,
  readyAt: string,
  atMaghrib = false,
): Promise<void> {
  await lockOrder(ctx, orderId)
  const { releaseLeadMinutes } = await readSettings(ctx)
  // A time the guest chose is no longer Maghrib's.
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ dueAt: readyAt, atMaghrib })
    .where('id', '=', orderId)
    .execute()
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
  return giveUpLines(ctx, order, null, GIVEN_UP_WITH_BOOKING)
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

/** Whether something paid for waits until staff have seen an ID. */
export async function aheadWaitsForId(ctx: Ctx, orderId: string): Promise<boolean> {
  const waiting = await ctx.tx
    .selectFrom('ordering.ticket')
    .select('id')
    .where('orderId', '=', orderId)
    .where('state', '=', 'held')
    .where('releaseAt', 'is', null)
    .limit(1)
    .executeTakeFirst()
  return waiting !== undefined
}
