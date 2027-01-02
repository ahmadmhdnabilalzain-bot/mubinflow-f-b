import {
  type Allergen,
  type BodyOf,
  CONSENT_WORDING,
  type GuestMenu,
  type guestOrderingApi,
  type ShopSettings,
  type ShopZone,
} from '@mubinflow/contracts'
import { covers, hasShape, mentionsAllergy, normalisePhone, type Point } from '@mubinflow/core'
import type { Ctx } from '../../../../platform/context.ts'
import { json } from '../../../../platform/db.ts'
import { conflict, invalid } from '../../../../platform/errors.ts'
import { addOrderCode, couponByCode } from '../../../catalog/index.ts'
import { guestForOrder } from '../../../guests/index.ts'
import { onlinePaymentsOn } from '../../../payments/index.ts'
import { LIMITS, nextFreeTime, ordersByPhone, pace, timeProblem, within } from '../../domain/guest.ts'
import { mapService } from '../../infrastructure/maps.ts'
import { placeGuestOrder } from '../guest-orders.ts'
import { redeemOffer } from '../offers.ts'
import { kitchenFull } from '../pace.ts'
import { touched } from '../shared.ts'
import { assertInCharge, ensureRestCheck, lockOpenOrder } from '../state.ts'
import { CHANNEL_OF, menuFor } from './menu.ts'
import { alreadySent } from './resend.ts'
import { shopSettings } from './shop.ts'
import { judgeUnproven, openForNumber, refuseIfManyUnpaid, vouchedFor } from './unproven.ts'
import {
  assertNotOver,
  blockedBy,
  guestSettings,
  isPaused,
  lockVisit,
  modeOf,
  type Standing,
  standing,
  type Visit,
  visitData,
} from './visit.ts'

type Send = BodyOf<typeof guestOrderingApi.send>

/** The delivery fee is a line on the bill, not a dish. One id stands for it on every invoice. */
export const DELIVERY_FEE_ITEM = '00000000-0000-4000-8000-00000000fee1'

/** Refuses what the guest's menu does not offer for ordering, whatever the request says. */
export function checkAgainstMenu(menu: GuestMenu, lines: Send['lines']): void {
  const items = new Map(menu.items.map((i) => [i.id, i]))
  // What a guest's page shows is what stands in a section. Anything else, such as a choice inside a set menu, is not
  // sold on its own.
  const listed = new Set(menu.sections.flatMap((s) => s.itemIds))
  for (const line of lines) {
    if (!listed.has(line.menuItemId)) throw conflict('not_sold_here', 'This is not sold here')
    for (const id of [line.menuItemId, ...(line.choices ?? []).map((c) => c.menuItemId)]) {
      const item = items.get(id)
      if (!item) throw conflict('not_sold_here', 'This is not sold here')
      if (item.askStaff === 'not_now') {
        throw conflict('not_served_now', `${item.name} is not served right now`, { about: item.name })
      }
      if (item.askStaff) {
        throw conflict('ask_staff', `Please ask our staff for ${item.name}`, { about: item.name })
      }
    }
  }
}

/** Slows down a phone, or somebody with many of them, that sends far more than a table would. */
async function checkLimits(ctx: Ctx, visit: Visit, lines: number): Promise<void> {
  const data = visitData(ctx)
  const tooMuch = () => conflict('too_many_orders', 'That is a lot at once. Please ask our staff')
  if (within(visit.sentAt, ctx.now, 10).length >= LIMITS.ordersPerPhone) throw tooMuch()
  if (visit.lineIds.length + lines > LIMITS.dishesPerPhone) throw tooMuch()
  if (!data.tableId) return
  const others = await ctx.tx
    .selectFrom('ordering.guestVisit')
    .select('sentAt')
    .where('branchId', '=', ctx.branch)
    .where('tableId', '=', data.tableId)
    .where('startedAt', '>', new Date(ctx.now.getTime() - 12 * 3_600_000).toISOString())
    .execute()
  const recent = others.reduce((s, v) => s + within(v.sentAt, ctx.now, 10).length, 0)
  if (recent >= LIMITS.ordersPerTable) throw tooMuch()
}

interface ShopOrder {
  /** Nobody vouches for the number, and the kitchen would start before any money is there. */
  unproven: boolean
  /** Staff accept it before the kitchen hears of it. */
  hold: boolean
  name: string
  phone: string
  address: string | null
  dueAt: string | null
  fee: { name: string; nameAr: string; fils: number } | null
  minOrderFils: number
  settings: ShopSettings
  payFirst: boolean
}

/** An area with a circle or an outline is only for those who are in it. */
async function checkArea(
  ctx: Ctx,
  zone: ShopZone,
  centre: Point | null,
  given: Point | null,
  address: string,
): Promise<void> {
  if (!hasShape(zone)) return
  const point = given ?? (centre ? ((await mapService(ctx)?.locate(ctx, address, centre)) ?? null) : null)
  if (!point) throw invalid('location_needed', 'Share your location, so that we can see we reach you')
  if (covers(zone, centre, point) === false) {
    throw conflict('outside_area', 'You are outside this area')
  }
}

/** While the kitchen is busy only so many orders are promised for each quarter of an hour. */
async function checkRoom(
  ctx: Ctx,
  at: string | null,
  leadMinutes: number,
  perQuarter: number,
): Promise<void> {
  // One lock for the branch, so that two guests cannot both take the last place.
  await ctx.lock(`ordering.shop_slots:${ctx.branch}`)
  const orders = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['dueAt', 'openedAt'])
    .where('branchId', '=', ctx.branch)
    // Phone orders fill the same kitchen.
    .where('channel', 'in', ['web', 'phone', 'own_delivery'])
    .where('status', '!=', 'cancelled')
    .where('businessDay', '>=', new Date(ctx.now.getTime() - 8 * 86_400_000).toISOString().slice(0, 10))
    .execute()
  const promised = orders.map((o) =>
    o.dueAt ? Date.parse(o.dueAt) : Date.parse(o.openedAt) + leadMinutes * 60_000,
  )
  const wanted = at ? Date.parse(at) : ctx.now.getTime() + leadMinutes * 60_000
  const free = nextFreeTime(promised, wanted, perQuarter)
  if (free !== wanted) {
    throw conflict('slot_full', 'The kitchen is full at that time', {
      ...(free === null ? {} : { at: new Date(free).toISOString() }),
    })
  }
}

/** Checks the pick-up or delivery of an online order against what the shop offers now. */
async function readShopOrder(ctx: Ctx, visit: Visit, fulfilment: Send['fulfilment']): Promise<ShopOrder> {
  const shop = await shopSettings(ctx)
  if (!shop.enabled || shop.paused) {
    throw conflict('shop_closed', 'We are not taking online orders right now')
  }
  if (!fulfilment) throw invalid('fulfilment_needed', 'Choose pick-up or delivery')
  const { kind, at, name } = fulfilment
  if (!shop[kind]) throw conflict('shop_closed', 'This is not offered')
  const phone = normalisePhone(fulfilment.phone)
  if (!phone) throw invalid('phone_invalid', 'This is not a phone number')
  const { leadMinutes: usual, perQuarter } = pace(shop, shop.busy || (await kitchenFull(ctx)))
  const further = kind === 'delivery' ? shop.zones.find((z) => z.name === fulfilment.zone)?.extraMinutes : 0
  const leadMinutes = usual + (further ?? 0)
  const problem = timeProblem({ ...shop, leadMinutes }, at, ctx.now)
  if (problem) throw conflict(problem, 'Choose another time')
  if (perQuarter !== null) await checkRoom(ctx, at, leadMinutes, perQuarter)
  const payFirst = kind === 'pickup' ? shop.payFirstPickup : shop.payFirstDelivery
  if (payFirst && !(await onlinePaymentsOn(ctx))) {
    throw conflict('shop_closed', 'We cannot take payments right now. Please call us')
  }
  await ctx.lock(`ordering.shop_phone:${phone}`)
  // For everybody: knowing a regular's number must not be a way round.
  if ((await openForNumber(ctx, phone)) >= LIMITS.openPerNumber) {
    throw conflict('too_many_orders', 'There are orders open for this number already. Please call us')
  }
  // A proven number and a guest served before are taken at their word.
  const unproven = !(await vouchedFor(ctx, visit, phone))
  // What is paid first cannot fill the kitchen with made-up orders. Money is the proof, so nothing is held or counted.
  const held = unproven && !payFirst && (await judgeUnproven(ctx, shop)).hold
  if (unproven && payFirst) await refuseIfManyUnpaid(ctx)
  const hold = shop.acceptFirst || held || (payFirst && unproven)
  const base = { name, phone, dueAt: at, settings: shop, payFirst, unproven: unproven && !payFirst, hold }
  if (kind === 'pickup') return { ...base, address: null, fee: null, minOrderFils: 0 }
  const zone = shop.zones.find((z) => z.name === fulfilment.zone)
  if (!zone) throw invalid('area_needed', 'Choose your delivery area')
  const address = fulfilment.address?.trim()
  if (!address || address.length < 5) throw invalid('address_needed', 'Write where we should bring it')
  await checkArea(ctx, zone, shop.location, fulfilment.location ?? null, address)
  return {
    ...base,
    address: `${zone.name}: ${address}`,
    fee: {
      name: `Delivery to ${zone.name}`,
      nameAr: `التوصيل إلى ${zone.nameAr ?? zone.name}`,
      fils: zone.feeFils,
    },
    minOrderFils: zone.minOrderFils,
  }
}

export async function addFee(
  ctx: Ctx,
  orderId: string,
  fee: NonNullable<ShopOrder['fee']>,
  by = 'Guest',
): Promise<void> {
  const order = await lockOpenOrder(ctx, orderId)
  const { count } = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select((eb) => eb.fn.countAll<number>().as('count'))
    .where('orderId', '=', order.id)
    .executeTakeFirstOrThrow()
  await ctx.tx
    .insertInto('ordering.orderLine')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      branchId: ctx.branch,
      orderId,
      position: Number(count) + 1,
      menuItemId: DELIVERY_FEE_ITEM,
      name: fee.name,
      nameAr: fee.nameAr,
      itemType: 'service',
      prepArea: 'none',
      soldBy: 'portion',
      qty: 1_000,
      unitPriceFils: fee.fils,
      options: json([]),
      parts: json([]),
      grossFils: fee.fils,
      vatCategory: 'S',
      // No service charge and no municipality fee on bringing it.
      chargeable: false,
      // Never in the kitchen, so it is on the bill without being sent.
      state: 'sent',
      addedBy: by,
    })
    .execute()
  await ensureRestCheck(ctx, orderId)
}

/** Sends what a guest chose. Nobody has to accept it, unless the owner asked for that or an ID must be seen. */
export async function sendGuestOrder(
  ctx: Ctx,
  input: Send,
): Promise<{ orderNumber: number; waiting: boolean; payBy: string | null }> {
  await assertInCharge(ctx)
  const data = visitData(ctx)
  const visit = await lockVisit(ctx)
  // The same lock a waiter's screen takes to open the table, so two phones and a waiter make one order.
  if (data.tableId) await ctx.lock(`ordering.table:${data.tableId}`)
  // Before anything can refuse it: what has arrived already is answered, whatever happened since.
  const before = await alreadySent(ctx, visit, input.lines)
  if (before) return before
  const at: Standing = await standing(ctx, visit)
  assertNotOver(at)
  if (!ordersByPhone(await modeOf(ctx, data))) throw conflict('look_only', 'Please order with our staff')
  // Paying and calling staff go on; only new food is stopped.
  if (await isPaused(ctx, data.place))
    throw conflict('ordering_paused', 'Please order with our staff for now')
  const blocked = await blockedBy(ctx, visit, at)
  if (blocked === 'staff_opens') throw conflict('table_not_open', 'Ask our staff to open your table')
  if (blocked === 'daily_code') throw conflict('table_code_needed', 'Enter the code on your table')
  await checkLimits(ctx, visit, input.lines.length)
  checkAgainstMenu(await menuFor(ctx, data.place), input.lines)
  // An allergy tells something about health: it is kept only with its own yes.
  const aboutHealth = [input.note, ...input.lines.map((l) => l.note)].some((n) => n && mentionsAllergy(n))
  if (aboutHealth && !input.allergyConsent) {
    throw invalid('allergy_consent_needed', 'Agree that your allergy may be kept, or take it out of the note')
  }

  const shop = data.place === 'shop' ? await readShopOrder(ctx, visit, input.fulfilment) : null
  const known = visit.guestId ? await guestForOrder(ctx, visit.guestId) : null
  const name = input.name || (data.place === 'table' ? (visit.name ?? undefined) : undefined)
  const stated = input.allergies ?? []
  // Only a table has an order to add to. Every online and kiosk order is its own.
  const orderId = data.place === 'table' ? at.orderId : null
  const opened = orderId === null

  const placed = await placeGuestOrder(ctx, {
    channel: CHANNEL_OF[data.place],
    tableId: data.tableId,
    orderId,
    lines: input.lines,
    guestId: visit.guestId,
    customerName: shop?.name ?? (data.place === 'kiosk' ? (name ?? null) : null),
    phone: shop?.phone ?? null,
    address: shop?.address ?? null,
    dueAt: shop?.dueAt ?? null,
    note: input.note ?? null,
    signedAs: shop?.name ?? name ?? 'Guest',
    ...(known ? { avoids: known.avoids } : {}),
    // Somebody who asked to be remembered keeps it; for anybody else it is for this visit.
    ...(visit.guestId ? {} : { forThisVisit: stated }),
    allergic: [...new Set([...(known?.allergies.map((a) => a.allergen as Allergen) ?? []), ...stated])],
    hold: shop?.hold,
    ...(shop?.payFirst || (data.place === 'kiosk' && (await guestSettings(ctx)).kioskPayFirst)
      ? { payBy: new Date(ctx.now.getTime() + LIMITS.payWithinMinutes * 60_000).toISOString() }
      : {}),
  })

  if (aboutHealth) {
    await ctx.audit('ordering.health_consent', {
      entity: 'order',
      entityId: placed.orderId,
      details: { wording: CONSENT_WORDING.allergy.en },
    })
  }

  if (shop?.unproven) {
    await ctx.tx
      .updateTable('ordering.guestOrder')
      .set({ unproven: true })
      .where('id', '=', placed.orderId)
      .execute()
  }

  const { goodsFils } = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select((eb) => eb.fn.sum<number>('grossFils').as('goodsFils'))
    .where('id', 'in', placed.lineIds)
    .executeTakeFirstOrThrow()
  const goods = Number(goodsFils)
  // What the guest saw is what they agreed to. Anything else is shown to them first.
  const expected = goods + (shop?.fee?.fils ?? 0)
  if (input.expectedFils !== undefined && input.expectedFils !== expected) {
    throw conflict('price_changed', 'A price changed. Look at your order once more', { fils: expected })
  }
  if (shop) {
    if (goods < shop.minOrderFils) {
      throw conflict('below_minimum', 'The order is below the smallest for this area', {
        fils: shop.minOrderFils,
      })
    }
    if (goods > shop.settings.maxOrderFils) {
      throw conflict('above_maximum', 'Please call us for an order of this size')
    }
    if (shop.fee && shop.fee.fils > 0) await addFee(ctx, placed.orderId, shop.fee)
  }
  // One box takes both kinds of code: a coupon of the menu, or the code from a slip.
  if (input.offerCode && (await couponByCode(ctx, input.offerCode))) {
    await addOrderCode(ctx, placed.orderId, input.offerCode)
    await touched(ctx, placed.orderId)
  } else if (input.offerCode) {
    if (!shop) throw invalid('offer_unknown', 'Codes are for online orders')
    await redeemOffer(ctx, {
      code: input.offerCode,
      phone: shop.phone,
      orderId: placed.orderId,
      lineIds: placed.lineIds,
      goodsFils: goods,
    })
  }

  await ctx.tx
    .updateTable('ordering.guestVisit')
    .set({
      orderId: placed.orderId,
      name: name ?? shop?.name ?? null,
      lineIds: [...visit.lineIds, ...placed.lineIds],
      sentAt: [...within(visit.sentAt, ctx.now, 60), ctx.now.toISOString()],
    })
    .where('id', '=', visit.id)
    .execute()

  // A photographed code cannot be told from a real one, so staff hear of a phone ordering at a table nobody opened.
  if (data.tableId && opened) {
    await ctx.notify({
      kind: 'ordering.guest_seated',
      permission: 'ordering.take_orders',
      params: { table: data.tableName ?? '', number: placed.orderNumber },
      link: `/pos/order/${placed.orderId}`,
      dedupeKey: `ordering.guest_seated:${placed.orderId}`,
    })
  }
  return { orderNumber: placed.orderNumber, waiting: placed.awaitingStaff, payBy: placed.payBy }
}
