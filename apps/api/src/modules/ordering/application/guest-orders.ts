import { OrderLineInput, type OrderLineRequest } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { sendLines } from './kitchen.ts'
import { giveBack, insertLines, linesById, logAllergyConfirmations, priceLines } from './lines.ts'
import { attachGuest, openOrder } from './orders.ts'
import { readSettings } from './settings.ts'
import { touched } from './shared.ts'
import { lockOpenOrder } from './state.ts'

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
  /** Staff must accept it before the kitchen sees it. */
  awaitingStaff: boolean
}

/**
 * An order a guest places alone, from their phone. It joins the table's order and goes straight to the
 * kitchen, unless the branch accepts by hand or something needs an ID check.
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
        note: input.note,
        guestId: input.guestId,
      })
    ).order.id
  let order = await lockOpenOrder(ctx, orderId)
  if (input.guestId && !order.guestId) {
    await attachGuest(ctx, order, input.guestId)
    order = await lockOpenOrder(ctx, orderId)
  }
  const priced = await priceLines(ctx, order, lines, { channel, confirmedBy: 'Guest' })
  const { acceptGuestOrders } = await readSettings(ctx)
  const awaitingStaff = acceptGuestOrders || priced.lines.some((l) => l.needsIdCheck)
  const lineIds = await insertLines(
    ctx,
    order,
    priced.lines,
    awaitingStaff ? 'pending' : 'draft',
    priced.guest?.name ?? input.customerName ?? 'Guest',
  )
  if (awaitingStaff) {
    await ctx.notify({
      kind: 'ordering.guest_order',
      permission: 'ordering.take_orders',
      params: { number: order.number },
      link: `/pos/order/${orderId}`,
      dedupeKey: `ordering.guest_order:${lineIds[0]}`,
    })
  } else {
    await sendLines(ctx, order, await linesById(ctx, lineIds))
  }
  await touched(ctx, orderId)
  return { orderId, orderNumber: order.number, lineIds, awaitingStaff }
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
    await sendLines(ctx, order, lines)
  }
  await touched(ctx, orderId)
}
