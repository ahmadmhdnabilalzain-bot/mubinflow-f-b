import { type Allergen, OrderLineInput, type OrderLineRequest } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid } from '../../../platform/errors.ts'
import { guestSettings } from './guest/visit.ts'
import { tellFloor } from './guest-news.ts'
import { sendLines, warnKitchen } from './kitchen.ts'
import {
  confirmAllergies,
  giveBack,
  insertLines,
  linesById,
  logAllergyConfirmations,
  priceLines,
} from './lines.ts'
import { attachGuest, openOrder } from './orders.ts'
import { readSettings } from './settings.ts'
import { allergiesOf, takeOn, touched } from './shared.ts'
import { lockOpenOrder, type OrderRow } from './state.ts'
import { noteStated } from './stated-allergies.ts'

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
  /** For the online shop: where to deliver, and when it is wanted. */
  address?: string | null
  dueAt?: string | null
  /** The name this phone gave, shown next to its lines. */
  signedAs?: string | null
  /** Of the person ordering, known from their confirmed phone number. */
  allergic?: readonly Allergen[]
  avoids?: readonly string[]
  /** Staff accept it first, whatever the branch does for tables. The online shop has its own switch. */
  hold?: boolean | undefined
  /** Of `allergic`, what is to be forgotten once the visit is over. */
  forThisVisit?: readonly Allergen[] | undefined
  /** The kitchen gets it only once it is paid, which has to happen by this moment. */
  payBy?: string | undefined
  /** Prices set by the venue for this order only, by menu item: leftovers. */
  fixedPrices?: ReadonlyMap<string, number> | undefined
  /** Ordered ahead: alcohol and shisha are paid now and made only once staff have seen the ID at the table. */
  idAtTable?: boolean | undefined
}

export interface GuestOrderResult {
  orderId: string
  orderNumber: number
  lineIds: string[]
  /** Lines the kitchen does not see until staff accept them. */
  waitingLineIds: string[]
  /** Some or all of it must be accepted by staff first. */
  awaitingStaff: boolean
  /** Set when it waits for payment. */
  payBy: string | null
}

/**
 * Puts a guest's note under the notes already there, with the name of who wrote it, and remembers the name
 * so that a request to be forgotten can take it out.
 */
async function signOrder(
  ctx: Ctx,
  orderId: string,
  by: string,
  note: string | undefined,
  allergic: readonly Allergen[],
): Promise<OrderRow> {
  const order = await lockOpenOrder(ctx, orderId)
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({
      // Somebody at the table is allergic, whoever holds the phone: the kitchen and the waiter must know.
      allergies: [...new Set([...order.allergies, ...allergic])],
      // The newest are kept if a long evening fills the field the waiter can edit.
      note: note ? [order.note, `${by}: ${note}`].filter(Boolean).join('\n').slice(-4000) : order.note,
      signedBy: by === 'Guest' ? order.signedBy : [...new Set([...order.signedBy, by])],
    })
    .where('id', '=', orderId)
    .execute()
  return lockOpenOrder(ctx, orderId)
}

/**
 * A table the host seated or a waiter opened, on which nothing was taken yet: what follows is a guest's own order
 * and reports should see it so. It stays a table order, with its tables and its charges.
 */
async function markAsGuestOrder(ctx: Ctx, order: OrderRow): Promise<void> {
  if (order.channel === 'table_qr') return
  const taken = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('id')
    .where('orderId', '=', order.id)
    .where('state', '!=', 'removed')
    .executeTakeFirst()
  if (taken) return
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({ channel: 'table_qr' })
    .where('id', '=', order.id)
    .execute()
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
        address: input.address,
        dueAt: input.dueAt,
      })
    ).order.id
  let order = await lockOpenOrder(ctx, orderId)
  if (input.guestId && !order.guestId) await attachGuest(ctx, order, input.guestId)
  order = await lockOpenOrder(ctx, orderId)
  if (input.tableId) await markAsGuestOrder(ctx, order)
  order = await lockOpenOrder(ctx, orderId)
  const priced = await priceLines(ctx, order, lines, {
    channel,
    confirmedBy: 'Guest',
    ...(input.allergic ? { alsoAllergic: input.allergic } : {}),
    ...(input.avoids ? { alsoAvoids: input.avoids } : {}),
  })
  if (input.fixedPrices) {
    priced.lines = priced.lines.map((l) => {
      const price = input.fixedPrices?.get(l.menuItemId as string)
      return price === undefined
        ? l
        : { ...l, unitPriceFils: price, grossFils: (price * (l.qty as number)) / 1000, priceSet: true }
    })
  }
  const by = input.signedAs ?? priced.guest?.name ?? input.customerName ?? 'Guest'
  const note = input.note?.trim().slice(0, 300)
  // Before they are written on the order: one that is there already is not this guest's to take away.
  await noteStated(ctx, order, input.forThisVisit ?? [])
  order = await signOrder(ctx, orderId, by, note, input.allergic ?? [])
  if (input.allergic?.length) await warnKitchen(ctx, orderId)
  const { acceptGuestOrders } = await readSettings(ctx)
  // Paying first takes the place of staff accepting it. Nothing free has to be paid for.
  const payFirst = input.payBy && priced.lines.some((l) => l.grossFils > 0) ? input.payBy : undefined
  const forId = payFirst && !input.idAtTable ? priced.lines.find((l) => l.needsIdCheck) : undefined
  if (forId) {
    throw conflict('needs_id_ask', `Please order ${forId.name} with our staff`, { about: forId.name })
  }
  const unconfirmed = input.tableId !== undefined && (await unconfirmedTable(ctx, order))
  const waits = priced.lines.map(
    (l) => !payFirst && ((input.hold ?? (acceptGuestOrders || unconfirmed)) || l.needsIdCheck),
  )
  if (payFirst) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ payBy: payFirst })
      .where('id', '=', orderId)
      .execute()
    order = await lockOpenOrder(ctx, orderId)
  }
  const lineIds = await insertLines(
    ctx,
    order,
    priced.lines,
    (i) => (waits[i] ? 'pending' : 'draft'),
    by,
    'Guest',
    true,
  )
  const waitingLineIds = lineIds.filter((_, i) => waits[i])
  // Every till rings for it until somebody has looked. One that is paid first rings when the money has come.
  if (!payFirst) await tellFloor(ctx, orderId)
  const goNow = lineIds.filter((_, i) => !waits[i])
  if (goNow.length > 0 && !payFirst) await sendLines(ctx, order, await linesById(ctx, goNow))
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
    payBy: payFirst ?? null,
  }
}

/**
 * Where the venue asks a waiter to confirm a free table: nobody of the staff opened it, and nothing on it has gone to
 * the kitchen yet. A photograph of the code, used from elsewhere, then cooks nothing.
 */
async function unconfirmedTable(ctx: Ctx, order: OrderRow): Promise<boolean> {
  if (order.waiterId || (await guestSettings(ctx)).tableCheck !== 'first_order') return false
  const sent = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select('id')
    .where('orderId', '=', order.id)
    .where('sentAt', 'is not', null)
    .limit(1)
    .executeTakeFirst()
  return sent === undefined
}

/** A delivery fee without anything to deliver is not owed. */
async function dropLoneFee(ctx: Ctx, orderId: string): Promise<void> {
  const left = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select(['id', 'chargeable', 'sentAt'])
    .where('orderId', '=', orderId)
    .where('state', 'in', ['draft', 'pending', 'sent'])
    .execute()
  if (left.length === 0 || left.some((l) => l.chargeable || l.sentAt)) return
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ state: 'removed' })
    .where(
      'id',
      'in',
      left.map((l) => l.id),
    )
    .execute()
}

/** Staff answer what a guest ordered from their phone. */
export async function answerGuestLines(
  ctx: Ctx,
  orderId: string,
  input: { accept: boolean; reason?: string | null | undefined; confirmAllergy?: boolean },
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
  // An allergy may have been told since the guest ordered.
  if (input.accept) {
    const known = await allergiesOf(ctx, order)
    await confirmAllergies(ctx, order, await linesById(ctx, ids), known, input.confirmAllergy ?? false)
  }
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ state: input.accept ? 'draft' : 'removed' })
    .where('id', 'in', ids)
    .execute()
  const lines = await linesById(ctx, ids)
  if (!input.accept) {
    await giveBack(ctx, lines)
    await dropLoneFee(ctx, orderId)
  }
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
    await sendLines(ctx, order, lines, { askId: true })
  }
  await touched(ctx, orderId)
}
