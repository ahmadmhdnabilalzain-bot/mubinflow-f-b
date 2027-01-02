import type { BeachPage, OnlineBeach, OnlineSpotInput, OnlineSpotStatus } from '@mubinflow/contracts'
import { addDays, computeTax, normalisePhone } from '@mubinflow/core'
import type { z } from 'zod'
import { SYSTEM_ACTOR } from '../../../platform/actor.ts'
import type { Ctx } from '../../../platform/context.ts'
import { withSystem } from '../../../platform/db.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { type PublicCtx, runAs } from '../../../platform/http.ts'
import { sellableMenu } from '../../catalog/index.ts'
import { listBrands } from '../../identity/index.ts'
import { checkForPayment, countAwaitingPayment } from '../../ordering/index.ts'
import { onlinePaymentsOn, startOnlinePayment } from '../../payments/index.ts'
import { feeProfile } from '../../tax/index.ts'
import { bookSpot, counterPrices, withPassNames } from './beach.ts'
import { HOTEL, requireVenue, tradingDay } from './venue.ts'

/** How far ahead guests may book. */
const DAYS_AHEAD = 30
/** A little longer than a payment page stays open. After this an unpaid booking is given up. */
const PAY_MINUTES = 35
/** Unpaid bookings one phone number can hold at a time, so that nobody empties the beach without paying. */
const MAX_WAITING = 2
/** And all guests of a branch together: numbers typed on a page cost nothing, so a limit per number is not enough. */
const MAX_WAITING_ALL = 10

const stored = (ctx: Ctx) =>
  ctx.tx
    .selectFrom('segments.beachPage')
    .select(['online', 'passItemIds'])
    .where('branchId', '=', ctx.branch)
    .executeTakeFirst()

export async function beachPageSettings(ctx: Ctx): Promise<BeachPage> {
  await requireVenue(ctx, HOTEL)
  const row = await stored(ctx)
  return {
    online: row?.online ?? false,
    passItemIds: row?.passItemIds ?? [],
    url: `${ctx.services.guestUrl()}/beach-book/${ctx.branch}`,
    payable: await onlinePaymentsOn(ctx),
  }
}

export async function saveBeachPage(ctx: Ctx, input: { online: boolean; passItemIds: string[] }) {
  await requireVenue(ctx, HOTEL)
  if (input.online && !(await onlinePaymentsOn(ctx))) {
    throw invalid('online_payments_off', 'Online payment is not set up')
  }
  await ctx.tx
    .insertInto('segments.beachPage')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, ...input })
    .onConflict((c) => c.columns(['companyId', 'branchId']).doUpdateSet(input))
    .execute()
  await ctx.audit('segments.beach_page_saved', { details: { online: input.online } })
  await ctx.live('segments')
  return { ok: true as const }
}

/** Runs for a guest in the company that owns the branch. A branch without the page looks like no page at all. */
async function forGuest<T>(ctx: PublicCtx, branchId: string, work: (c: Ctx) => Promise<T>): Promise<T> {
  const row = await withSystem(ctx.services.db, (tx) =>
    tx
      .selectFrom('segments.beachPage')
      .select('companyId')
      .where('branchId', '=', branchId)
      .executeTakeFirst(),
  )
  if (!row) throw notFound('Booking page')
  const actor = { ...SYSTEM_ACTOR, kind: 'guest' as const, name: 'Online booking' }
  return runAs(ctx.services, { companyId: row.companyId, branchId, actor }, work)
}

async function openPage(ctx: Ctx) {
  const page = await stored(ctx)
  const branch = await requireVenue(ctx, HOTEL)
  if (!page?.online || branch.status !== 'active' || !(await onlinePaymentsOn(ctx))) {
    throw notFound('Booking page')
  }
  return { page, branch }
}

export function onlineBeach(
  ctx: PublicCtx,
  branchId: string,
  wanted: string | undefined,
): Promise<OnlineBeach> {
  return forGuest(ctx, branchId, async (c) => {
    const { page, branch } = await openPage(c)
    const [brand] = await listBrands(c)
    const first = await tradingDay(c)
    const last = addDays(first, DAYS_AHEAD)
    const day = wanted && wanted >= first && wanted <= last ? wanted : first
    // A guest is shown what they will pay: service charge, fee and VAT in, as on the bill.
    const charges = await feeProfile(c, { channel: 'web' })
    const pays = (fils: number) =>
      computeTax([{ id: 'one', amountFils: fils, vatCategory: 'S', chargeable: true }], charges).totalFils
    const prices = await counterPrices(c)
    const taken = new Set(
      (
        await c.tx
          .selectFrom('segments.spotBooking')
          .select('spotId')
          .where('branchId', '=', c.branch)
          .where('day', '=', day)
          .where('status', '<>', 'cancelled')
          .execute()
      ).map((b) => b.spotId),
    )
    const spots = await c.tx
      .selectFrom('segments.spot')
      .select(['id', 'name', 'kind', 'zone', 'menuItemId'])
      .where('branchId', '=', c.branch)
      .where('active', '=', true)
      .orderBy('row')
      .orderBy('col')
      .execute()
    const menu = await sellableMenu(c, { channel: 'counter' })
    return {
      venueName: brand?.name ?? branch.name,
      venueNameAr: brand?.nameAr ?? null,
      branchName: branch.name,
      branchNameAr: branch.nameAr,
      brand: { logoFileId: brand?.logoFileId ?? null, color: brand?.color ?? null },
      firstDate: first,
      lastDate: last,
      day,
      spots: spots.flatMap(({ menuItemId, ...s }) => {
        const priceFils = prices.get(menuItemId)
        return taken.has(s.id) || priceFils === undefined
          ? []
          : [{ ...s, kind: s.kind as 'sunbed', priceFils: pays(priceFils) }]
      }),
      passes: page.passItemIds.flatMap((id) => {
        const item = menu.items.find((i) => i.id === id)
        return item && item.priceFils !== null && !item.soldOut
          ? [{ menuItemId: id, name: item.name, nameAr: item.nameAr, priceFils: pays(item.priceFils) }]
          : []
      }),
    }
  })
}

export function bookOnline(ctx: PublicCtx, branchId: string, input: z.output<typeof OnlineSpotInput>) {
  return forGuest(ctx, branchId, async (c) => {
    const { page } = await openPage(c)
    const phone = normalisePhone(input.phone)
    if (!phone) throw invalid('bad_phone', 'Enter a mobile number')
    if (input.day > addDays(await tradingDay(c), DAYS_AHEAD)) {
      throw invalid('date_not_open', 'This date cannot be booked online')
    }
    if (!input.spotId && !page.passItemIds.includes(input.menuItemId ?? '')) {
      throw invalid('pass_needed', 'Choose the pass')
    }
    await c.lock(`segments.beach_phone:${phone}`)
    const waiting = await c.tx
      .selectFrom('segments.spotBooking')
      .select('id')
      .where('branchId', '=', c.branch)
      .where('phone', '=', phone)
      .where('paid', '=', false)
      .where('status', '=', 'booked')
      .where('id', '<>', input.requestId)
      .execute()
    if (waiting.length >= MAX_WAITING) {
      throw conflict('pay_the_others', 'Pay for your other booking first')
    }
    await c.lock(`segments.beach_online:${c.branch}`)
    const recent = await c.tx
      .selectFrom('segments.spotBooking')
      .select('orderId')
      .where('branchId', '=', c.branch)
      .where('paid', '=', false)
      .where('status', '=', 'booked')
      .where('createdAt', '>', new Date(c.now.getTime() - PAY_MINUTES * 60_000).toISOString())
      .where('id', '<>', input.requestId)
      .execute()
    const unpaid = await countAwaitingPayment(
      c,
      recent.map((r) => r.orderId),
    )
    if (unpaid >= MAX_WAITING_ALL) {
      throw conflict('too_many_unpaid', 'Many bookings are waiting to be paid. Try again in a little while')
    }
    const { requestId, language, ...booking } = input
    const made = await bookSpot(
      c,
      requestId,
      { ...booking, phone },
      { payBy: new Date(c.now.getTime() + PAY_MINUTES * 60_000).toISOString() },
    )
    const order = await c.tx
      .selectFrom('segments.spotBooking')
      .select(['checkId', 'status', 'paid', 'phone'])
      .where('id', '=', made.id)
      .executeTakeFirstOrThrow()
    // Somebody else's booking id: say nothing about it.
    if (order.phone !== phone || order.status === 'cancelled') throw notFound('Booking')
    if (order.paid) throw conflict('check_paid', 'This is already paid')
    const total = await checkTotal(c, order.checkId)
    const { payUrl } = await startOnlinePayment(c, {
      purpose: 'check',
      checkId: order.checkId,
      reference: requestId,
      amountFils: total,
      tipFils: 0,
      returnPath: `/beach-book/${branchId}?booking=${requestId}`,
      language,
    })
    return { payUrl }
  })
}

async function checkTotal(ctx: Ctx, checkId: string): Promise<number> {
  const check = await checkForPayment(ctx, checkId)
  if (!check) throw notFound('Check')
  return check.openFils
}

export function onlineStatus(ctx: PublicCtx, branchId: string, id: string): Promise<OnlineSpotStatus> {
  return forGuest(ctx, branchId, async (c) => {
    const row = await c.tx
      .selectFrom('segments.spotBooking as b')
      .leftJoin('segments.spot as s', 's.id', 'b.spotId')
      .select([
        'b.day',
        'b.name',
        's.name as spot',
        'b.persons',
        'b.status',
        'b.paid',
        'b.spotId',
        'b.menuItemId',
      ])
      .where('b.id', '=', id)
      .where('b.branchId', '=', c.branch)
      .executeTakeFirst()
    if (!row) throw notFound('Booking')
    const [{ paid, status, spotId: _, ...rest }] = (await withPassNames(c, [row])) as [
      typeof row & {
        passName: string | null
        passNameAr: string | null
      },
    ]
    return { ...rest, status: status === 'cancelled' ? 'cancelled' : paid ? 'paid' : 'waiting' }
  })
}
