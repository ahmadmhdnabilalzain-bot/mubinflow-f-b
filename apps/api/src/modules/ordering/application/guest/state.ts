import type { Allergen, GuestOrder, GuestState } from '@mubinflow/contracts'
import { consumerNotice } from '../../../../platform/consumer.ts'
import type { Ctx } from '../../../../platform/context.ts'
import { deliveryNews } from '../../../../platform/delivery-news.ts'
import { runsThisBranch } from '../../../../platform/responsibility.ts'
import { guestForOrder, loyaltyFor } from '../../../guests/index.ts'
import { getBranch } from '../../../identity/index.ts'
import { heldForBill, onlinePaymentsOn } from '../../../payments/index.ts'
import { lineIsDown } from '../../../sync/index.ts'
import { feeProfile, refundsOfInvoices } from '../../../tax/index.ts'
import { lineStatus, paysByPhone } from '../../domain/guest.ts'
import { guestCodeSender } from '../../infrastructure/codes.ts'
import { orderView } from '../view.ts'
import { CHANNEL_OF } from './menu.ts'
import { guestTaste } from './past.ts'
import { notRatedYet, visitNames, visitOver } from './rating.ts'
import { receiptToken } from './receipt.ts'
import { takenKeys } from './resend.ts'
import { shopSettings } from './shop.ts'
import {
  blockedBy,
  guestSettings,
  isPaused,
  lockVisit,
  modeOf,
  peekVisit,
  standing,
  type Visit,
  visitData,
} from './visit.ts'

/** The bill a guest sees: their table's, or their own. No staff names, no phone numbers, no reasons. */
async function orderFor(
  ctx: Ctx,
  orderId: string,
  visit: Visit | undefined,
  awaitingPayment: boolean,
): Promise<GuestOrder> {
  const order = await orderView(ctx, orderId)
  const rows = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select(['id', 'fromGuest', 'addedBy', 'state', 'name', 'nameAr', 'qty'])
    .where('orderId', '=', orderId)
    .execute()
  const row = new Map(rows.map((r) => [r.id, r]))
  const mine = new Set(visit?.lineIds ?? [])
  const byGuest = (id: string) => {
    const found = row.get(id)
    return found?.fromGuest && found.addedBy !== 'Guest' ? found.addedBy : null
  }
  const lines: GuestOrder['lines'] = order.lines.map((l) => ({
    id: l.id,
    name: l.name,
    nameAr: l.nameAr,
    qty: l.qty,
    soldBy: l.soldBy,
    options: [
      ...l.options.map(({ name, nameAr, qty }) => ({ name, nameAr, qty })),
      ...l.parts.map((p) => ({ name: p.name, nameAr: p.nameAr, qty: 1 })),
    ],
    // What staff wrote on a line is for the kitchen.
    note: mine.has(l.id) ? l.note : null,
    by: byGuest(l.id),
    mine: mine.has(l.id),
    status: awaitingPayment && l.state === 'draft' ? ('unpaid' as const) : lineStatus(l.state, l.kitchen),
    amountFils: l.amountFils,
  }))
  // What staff refused is taken off the bill. Whoever asked for it is told.
  for (const refused of rows.filter((r) => r.state === 'removed' && mine.has(r.id))) {
    lines.push({
      id: refused.id,
      name: refused.name,
      nameAr: refused.nameAr,
      qty: refused.qty,
      soldBy: 'portion',
      options: [],
      note: null,
      by: null,
      mine: true,
      status: 'refused',
      amountFils: 0,
    })
  }
  return {
    orderNumber: order.number,
    lines,
    totals: order.totals,
    paidFils: order.paidFils,
    openFils: Math.max(0, order.openFils - (await heldForBill(ctx, order.id))),
    billAsked: order.billAskedAt !== null,
    dueAt: order.dueAt,
    delivery: await deliveryNews(ctx, order.id),
  }
}

/** Invoices of this visit's order. One made out to a company stays with whoever asked for it. */
async function receiptsOf(ctx: Ctx, orderId: string): Promise<GuestState['receipts']> {
  const checks = await ctx.tx
    .selectFrom('ordering.guestCheck')
    .select(['invoiceId', 'invoiceNumber', 'totalFils'])
    .where('orderId', '=', orderId)
    .where('status', '=', 'paid')
    .where('buyer', 'is', null)
    .orderBy('number')
    .execute()
  const refunds = await refundsOfInvoices(
    ctx,
    checks.flatMap((c) => c.invoiceId ?? []),
  )
  const refunded = (invoiceId: string) =>
    refunds.reduce((sum, r) => sum + (r.invoiceId === invoiceId ? r.totalFils : 0), 0)
  return Promise.all(
    checks.flatMap((c) =>
      c.invoiceId && c.invoiceNumber
        ? [
            receiptToken(ctx, c.invoiceId).then((token) => ({
              number: c.invoiceNumber as string,
              token,
              totalFils: c.totalFils ?? 0,
              refundedFils: refunded(c.invoiceId as string),
            })),
          ]
        : [],
    ),
  )
}

/** What the guest has collected. Nothing is shown where the venue gives neither points nor stamps. */
async function cardOf(ctx: Ctx, guestId: string): Promise<NonNullable<GuestState['known']>['card']> {
  const { points, pointsValueFils, stamps, rewards } = await loyaltyFor(ctx, guestId)
  const collects = points > 0 || stamps.length > 0 || rewards.some((r) => r.paysWith === 'points')
  return collects
    ? { points, pointsValueFils, stamps: stamps.map(({ rewardId: _id, ...stamp }) => stamp) }
    : null
}

export async function guestState(ctx: Ctx): Promise<GuestState> {
  const data = visitData(ctx)
  let visit = await peekVisit(ctx)
  const at = await standing(ctx, visit)
  let money = at.own
  const blocked = at.over ? null : await blockedBy(ctx, visit, at)
  // Remember the table's order while it is open, so that the receipt can be found after it is paid. A page that only
  // shows the cloud's copy writes nothing.
  if (!at.over && !blocked && at.orderId && visit?.orderId !== at.orderId && (await runsThisBranch(ctx))) {
    visit = await lockVisit(ctx)
    await ctx.tx
      .updateTable('ordering.guestVisit')
      .set({ orderId: at.orderId })
      .where('id', '=', visit.id)
      .execute()
    visit = { ...visit, orderId: at.orderId }
    money = undefined
  }
  const settings = await guestSettings(ctx)
  const mode = await modeOf(ctx, data)
  const profile = await feeProfile(ctx, { channel: CHANNEL_OF[data.place] })
  const guestId = visit ? visit.guestId : data.guestId
  const known = guestId ? await guestForOrder(ctx, guestId) : null
  // A phone that has not passed the owner's check does not see what the table is having.
  const orderId = blocked ? null : (visit?.orderId ?? at.orderId)
  const mayShow = orderId !== null && (!at.over || visit?.orderId === orderId)
  if (!money && visit?.orderId) {
    money = await ctx.tx
      .selectFrom('ordering.guestOrder')
      .select(['status', 'payBy'])
      .where('id', '=', visit.orderId)
      .where('branchId', '=', ctx.branch)
      .executeTakeFirst()
  }
  const payBy = money?.status === 'open' ? money.payBy : null
  const notPaid = money?.status === 'cancelled' && money.payBy !== null
  return {
    visit: at.over ? 'over' : 'open',
    mode,
    // Said before the guest chooses anything. What the table has already had can still be seen and paid.
    blocked:
      (await getBranch(ctx)).status !== 'active'
        ? 'branch_paused'
        : (await isPaused(ctx, data.place))
          ? 'paused'
          : blocked,
    callWaiter: data.place === 'table' && settings.callWaiter,
    callManager: data.place === 'table' && settings.callManager,
    // Only what would work now: asked anew every time, so that switching payment off takes the button away.
    canPayOnline:
      // A venue's own server with its line down cannot reach the payment gateway: no button that would only fail.
      !lineIsDown(ctx.services) &&
      (await onlinePaymentsOn(ctx)) &&
      (data.place === 'table'
        ? paysByPhone(mode)
        : data.place === 'shop' && (payBy !== null || (await shopSettings(ctx)).onlinePayment)),
    name: visit?.name ?? null,
    known: known
      ? {
          name: known.name,
          allergies: known.allergies.map((a) => a.allergen as Allergen),
          avoids: known.avoids,
          ...(await guestTaste(ctx, known.id)),
          card: await cardOf(ctx, known.id),
        }
      : null,
    canKnow: (await guestCodeSender(ctx)) !== null,
    minimumChargeFils: (await consumerNotice(ctx)).minimumChargeFils,
    charges: {
      serviceChargeBp: profile.serviceChargeBp,
      municipalityFeeBp: profile.municipalityFeeBp,
      vatBp: profile.vatBp,
      priceBasis: profile.priceBasis,
      feeOnServiceCharge: profile.feeOnServiceCharge,
      vatOnFee: profile.vatOnFee,
    },
    // Nothing of an order that was given up is on a bill any more.
    order:
      mayShow && !notPaid
        ? await orderFor(ctx, orderId, visit, payBy !== null && orderId === visit?.orderId)
        : null,
    payBy,
    counterFirst: data.place === 'kiosk' && settings.kioskPayFirst,
    notPaid,
    // Asked once the bill is paid, which is when the visit is over.
    canRate:
      money?.status === 'closed' &&
      visit?.orderId != null &&
      (await visitOver(ctx, visit.orderId)) &&
      (await notRatedYet(ctx, await visitNames(ctx, visit))),
    taken: visit ? await takenKeys(ctx, visit) : [],
    receipts: visit?.orderId ? await receiptsOf(ctx, visit.orderId) : [],
  }
}
