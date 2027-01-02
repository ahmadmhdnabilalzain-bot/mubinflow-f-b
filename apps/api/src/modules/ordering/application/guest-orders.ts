import { OrderLineInput, type OrderLineRequest } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { sendLines } from './kitchen.ts'
import { giveBack, insertLines, linesById, logAllergyConfirmations, priceLines } from './lines.ts'
import { attachGuest, openOrder } from './orders.ts'
import { readSettings } from './settings.ts'
import { takeOn, touched } from './shared.ts'
import { lockOpenOrder, type OrderRow } from './state.ts'

export interface GuestOrderInput {
  /** The table the code was scanned on. Without it, a new takeaway or web order. */
  tableId?: string | null
  /** Add to this order, for a second round from the same phone. */
  orderId?: string | null
  channel?: 'table_qr' | 'web' | 'kiosk'
  lines: OrderLineRequest[]
  guestId?: string | null
  customerName?: string | null
  phone?: string | null
  note?: string | null
}

export interface GuestOrderResult {
  orderId: string
  orderNumber: number
  lineIds: string[]
  /** Lines the kitchen does not see until staff accept them. */
  waitingLineIds: string[]
  /** Some or all of it must be accepted by staff first. */
  awaitingStaff: boolean
}

/**
 * Puts a guest's note under the notes already there, with the name of who wrote it, and remembers the name
 * so that a request to be forgotten can take it out.
 */
async function signOrder(ctx: Ctx, orderId: string, by: string, note: string | undefined): Promise<OrderRow> {
  const order = await lockOpenOrder(ctx, orderId)
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({
      // The newest are kept if a long evening fills the field the waiter can edit.
      note: note ? [order.note, `${by}: ${note}`].filter(Boolean).join('\n').slice(-4000) : order.note,
      signedBy: by === 'Guest' ? order.signedBy : [...new Set([...order.signedBy, by])],
    })
    .where('id', '=', orderId)
    .execute()
  return lockOpenOrder(ctx, orderId)
}

/**
 * An order a guest places alone, from their phone. It joins the table's order and goes straight to the
 * kitchen. Only what needs an ID check waits for staff, or everything when the branch accepts by hand.
 *
 * The guest confirms allergy warnings themselves (confirmAllergy on the line).
 */
export async function placeGuestOrder(ctx: Ctx, input: GuestOrderInput): Promise<GuestOrderResult> {
  if (input.lines.length === 0) throw invalid('nothing_ordered', 'Nothing was chosen')
  const channel = input.channel ?? 'table_qr'
  const lines = input.lines.map((l) => OrderLineInput.parse(l))
  const orderId =
    input.orderId ??
    (
      await openOrder(ctx, {
        channel,
        tableIds: input.tableId ? [input.tableId] : [],
        customerName: input.customerName,
        phone: input.phone,
        guestId: input.guestId,
      })
    ).order.id
  let order = await lockOpenOrder(ctx, orderId)
  if (input.guestId && !order.guestId) await attachGuest(ctx, order, input.guestId)
  order = await lockOpenOrder(ctx, orderId)
  const priced = await priceLines(ctx, order, lines, { channel, confirmedBy: 'Guest' })
  const by = priced.guest?.name ?? input.customerName ?? 'Guest'
  const note = input.note?.trim().slice(0, 300)
  order = await signOrder(ctx, orderId, by, note)
  const { acceptGuestOrders } = await readSettings(ctx)
  const waits = priced.lines.map((l) => acceptGuestOrders || l.needsIdCheck)
  const lineIds = await insertLines(
    ctx,
    order,
    priced.lines,
    (i) => (waits[i] ? 'pending' : 'draft'),
    by,
    'Guest',
  )
  const waitingLineIds = lineIds.filter((_, i) => waits[i])
  const goNow = lineIds.filter((_, i) => !waits[i])
  if (goNow.length > 0) await sendLines(ctx, order, await linesById(ctx, goNow))
  if (waitingLineIds.length > 0) {
    await ctx.notify({
      kind: 'ordering.guest_order',
      permission: 'ordering.take_orders',
      params: { number: order.number },
      link: `/pos/order/${orderId}`,
      dedupeKey: `ordering.guest_order:${waitingLineIds[0]}`,
    })
  }
  await touched(ctx, orderId)
  return {
    orderId,
    orderNumber: order.number,
    lineIds,
    waitingLineIds,
    awaitingStaff: waitingLineIds.length > 0,
  }
}

/** Staff answer what a guest ordered from their phone. */
export async function answerGuestLines(
  ctx: Ctx,
  orderId: string,
  input: { accept: boolean; reason?: string | null | undefined },
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  const pending = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('id')
    .where('orderId', '=', orderId)
    .where('state', '=', 'pending')
    .execute()
  if (pending.length === 0) throw conflict('nothing_pending', 'Somebody already answered this order')
  const ids = pending.map((p) => p.id)
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ state: input.accept ? 'draft' : 'removed' })
    .where('id', 'in', ids)
    .execute()
  const lines = await linesById(ctx, ids)
  if (!input.accept) await giveBack(ctx, lines)
  await ctx.audit(input.accept ? 'ordering.guest_accepted' : 'ordering.guest_refused', {
    entity: 'order',
    entityId: orderId,
    details: {
      number: order.number,
      reason: input.reason ?? null,
      items: lines.map((l) => ({ name: l.name, qty: l.qty })),
    },
  })
  if (input.accept) {
    // The waiter now answers for what the guest ticked.
    await logAllergyConfirmations(
      ctx,
      order,
      lines.map((l) => ({ name: l.name, conflicts: l.allergyConflicts })),
      ctx.actor.name,
    )
    await takeOn(ctx, order)
    await sendLines(ctx, order, lines)
  }
  await touched(ctx, orderId)
}
