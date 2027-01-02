import type { BodyOf, PhoneOrderFacts, phoneOrderApi } from '@mubinflow/contracts'
import { formatAed, normalisePhone } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { findOrCreateGuest } from '../../guests/index.ts'
import { listBranches } from '../../identity/index.ts'
import { onlinePaymentsOn } from '../../payments/index.ts'
import { feeProfile } from '../../tax/index.ts'
import { LIMITS, pace } from '../domain/guest.ts'
import { guestLinkSender } from '../infrastructure/receipts.ts'
import { linkToken } from './guest/links.ts'
import { guestTaste } from './guest/past.ts'
import { addFee, DELIVERY_FEE_ITEM } from './guest/send.ts'
import { shopSettings } from './guest/shop.ts'
import { attachGuest } from './orders.ts'
import { kitchenFull } from './pace.ts'
import { touched } from './shared.ts'
import { assertUnpaid, loadState, lockOpenOrder, type OrderRow, resetSplit, sumTotals } from './state.ts'
import { guestBase } from './web-address.ts'

/** Orders that are not served at a table, where somebody wants their food brought or collects it. */
const AWAY = new Set(['phone', 'takeaway', 'own_delivery'])

const assertAway = (order: Pick<OrderRow, 'channel'>) => {
  if (!AWAY.has(order.channel)) throw conflict('not_a_phone_order', 'This order is for a table')
}

/** "Marina: Tower 3" as the area and the rest. */
function areaOf(address: string, zones: readonly { name: string }[]) {
  const zone = zones.find((z) => address.startsWith(`${z.name}: `))
  return zone ? { zone: zone.name, address: address.slice(zone.name.length + 2) } : { zone: null, address }
}

async function pastAddresses(ctx: Ctx, order: OrderRow, zones: readonly { name: string }[]) {
  const phone = order.phone ? normalisePhone(order.phone) : null
  if (!phone && !order.guestId) return []
  const rows = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select('address')
    .where('id', '!=', order.id)
    .where('address', 'is not', null)
    .where((eb) =>
      eb.or([
        ...(phone ? [eb('phone', '=', phone)] : []),
        ...(order.guestId ? [eb('guestId', '=', order.guestId)] : []),
      ]),
    )
    .orderBy('openedAt', 'desc')
    .limit(20)
    .execute()
  return [...new Set(rows.map((r) => r.address as string))].slice(0, 4).map((a) => areaOf(a, zones))
}

export async function phoneFacts(ctx: Ctx, orderId: string): Promise<PhoneOrderFacts> {
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .selectAll()
    .where('id', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!order) throw notFound('Order')
  assertAway(order)
  const shop = await shopSettings(ctx)
  const current = order.address ? areaOf(order.address, shop.zones) : null
  const busy = shop.busy || (await kitchenFull(ctx))
  return {
    pickup: true,
    delivery: shop.zones.length > 0,
    zones: shop.zones,
    leadMinutes: pace(shop, busy).leadMinutes,
    busy,
    kind: order.address ? 'delivery' : 'pickup',
    zone: current?.zone ?? null,
    address: current?.address ?? null,
    addresses: await pastAddresses(ctx, order, shop.zones),
    usual: order.guestId ? (await guestTaste(ctx, order.guestId)).usual : null,
    canSendLink: (await onlinePaymentsOn(ctx)) && (await guestLinkSender(ctx, 'payment_link')) !== null,
    elsewhere: await deliveredElsewhere(ctx),
  }
}

/** What the company's other branches deliver to, from each one's own shop settings. */
async function deliveredElsewhere(ctx: Ctx): Promise<PhoneOrderFacts['elsewhere']> {
  const branches = (await listBranches(ctx)).filter((b) => b.id !== ctx.branch && b.status === 'active')
  const found = await Promise.all(
    branches.map(async (b) => {
      const shop = await shopSettings(ctx.inBranch(b.id))
      return {
        branchName: b.name,
        branchNameAr: b.nameAr,
        zones: shop.delivery ? shop.zones.map((z) => z.name) : [],
      }
    }),
  )
  return found.filter((b) => b.zones.length > 0)
}

/**
 * Who it is for and how it gets to them. The delivery fee follows the area. Staff may go below the smallest order or
 * outside the shop's hours: they are talking to the caller.
 */
export async function savePhoneOrder(
  ctx: Ctx,
  orderId: string,
  input: BodyOf<typeof phoneOrderApi.save>,
): Promise<{ ok: true }> {
  const order = await lockOpenOrder(ctx, orderId)
  assertAway(order)
  const phone = normalisePhone(input.phone)
  if (!phone) throw invalid('phone_invalid', 'This is not a phone number')
  const shop = await shopSettings(ctx)
  const delivery = input.kind === 'delivery'
  const zone = delivery ? shop.zones.find((z) => z.name === input.zone) : undefined
  if (delivery && !zone) throw invalid('area_needed', 'Choose the delivery area')
  const street = input.address?.trim() ?? ''
  if (delivery && street.length < 5) throw invalid('address_needed', 'Write where to bring it')
  const state = await loadState(ctx, order)
  assertUnpaid(
    state,
    state.lines.filter((l) => l.menuItemId === DELIVERY_FEE_ITEM).map((l) => l.id),
  )

  // The channel says where the food goes, until the kitchen has it. The charges were set for a channel when the order
  // opened, so they follow only while nothing is on it: nothing already said to the caller changes under them.
  const cooked = state.lines.some((l) => l.sentAt !== null)
  const dishes = state.lines.filter((l) => l.state !== 'removed' && l.menuItemId !== DELIVERY_FEE_ITEM)
  const channel = delivery ? 'own_delivery' : order.channel === 'takeaway' ? 'takeaway' : 'phone'
  await ctx.tx
    .updateTable('ordering.guestOrder')
    .set({
      customerName: input.name || order.customerName,
      phone,
      address: zone ? `${zone.name}: ${street}` : null,
      dueAt: input.at,
      ...(cooked ? {} : { channel }),
      ...(dishes.length === 0 ? { feeProfile: JSON.stringify(await feeProfile(ctx, { channel })) } : {}),
    })
    .where('id', '=', orderId)
    .execute()

  await resetSplit(ctx, state)
  await ctx.tx
    .updateTable('ordering.orderLine')
    .set({ state: 'removed' })
    .where('orderId', '=', orderId)
    .where('menuItemId', '=', DELIVERY_FEE_ITEM)
    .execute()
  if (zone && zone.feeFils > 0) {
    await addFee(
      ctx,
      orderId,
      {
        name: `Delivery to ${zone.name}`,
        nameAr: `التوصيل إلى ${zone.nameAr ?? zone.name}`,
        fils: zone.feeFils,
      },
      ctx.actor.name,
    )
  }

  // So that their allergies apply to what is taken now.
  if (!order.guestId && input.name) {
    const { id } = await findOrCreateGuest(ctx, {
      name: input.name,
      phone,
      language: 'en',
      source: 'phone_order',
    })
    await attachGuest(ctx, await lockOpenOrder(ctx, orderId), id)
  }
  await touched(ctx, orderId)
  return { ok: true }
}

/** Sends the caller a link to pay, and with holdKitchen nothing is cooked until they did. */
export async function sendPayLink(
  ctx: Ctx,
  orderId: string,
  input: BodyOf<typeof phoneOrderApi.sendPayLink>,
): Promise<{ ok: true }> {
  const order = await lockOpenOrder(ctx, orderId)
  assertAway(order)
  const phone = order.phone ? normalisePhone(order.phone) : null
  if (!phone) throw invalid('phone_invalid', 'Write the caller’s number first')
  if (!(await onlinePaymentsOn(ctx))) throw invalid('online_payments_off', 'Online payment is not set up')
  const send = await guestLinkSender(ctx, 'payment_link')
  if (!send) throw conflict('messages_unavailable', 'No messages can be sent from this branch')
  const state = await loadState(ctx, order)
  const open = sumTotals(state.checks).totalFils - state.checks.reduce((s, c) => s + c.paidFils, 0)
  if (open <= 0) throw conflict('nothing_to_pay', 'There is nothing to pay')
  if (input.holdKitchen) {
    const sent = state.lines.some((l) => l.state === 'sent' && l.menuItemId !== DELIVERY_FEE_ITEM)
    if (sent) throw conflict('already_sent', 'The kitchen has this order already')
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ payBy: new Date(ctx.now.getTime() + LIMITS.payWithinMinutes * 60_000).toISOString() })
      .where('id', '=', orderId)
      .execute()
  }
  await send(ctx, {
    kind: 'payment_link',
    phone,
    link: `${await guestBase(ctx)}/bill/${await linkToken(ctx, 'bill', orderId)}`,
    number: String(order.number),
    amount: `AED ${formatAed(open)}`,
    language: input.language,
    // Pressed twice in a minute it is one message.
    key: `${orderId}:${open}:${Math.floor(ctx.now.getTime() / 60_000)}`,
  })
  await ctx.audit('ordering.pay_link_sent', {
    entity: 'order',
    entityId: orderId,
    details: { number: order.number, amountFils: open, holdKitchen: input.holdKitchen },
  })
  await touched(ctx, orderId)
  return { ok: true }
}
