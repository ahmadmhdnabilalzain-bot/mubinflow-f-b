import { randomInt } from 'node:crypto'
import { type EventPayload, type OfferReport, OfferSettings, type OfferSlip } from '@mubinflow/contracts'
import { addDays, localDate } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { offerDiscountIds } from '../../catalog/index.ts'
import { lineDiscount } from '../domain/money.ts'
import { addDiscount } from './discounts.ts'
import { tableIdsOf } from './shared.ts'
import { guestBase } from './web-address.ts'

const KEY = 'ordering.offer'
const NONE: OfferSettings = {
  enabled: false,
  percentBp: 1_000,
  validDays: 30,
  minOrderFils: 0,
  textEn: '',
  textAr: '',
  channels: {
    takeaway: false,
    own_delivery: false,
    phone: false,
    web: false,
    counter: false,
    aggregator: false,
  },
}

export const offerSettings = (ctx: Ctx) => ctx.setting(KEY, OfferSettings, NONE)

export async function saveOffer(ctx: Ctx, input: OfferSettings): Promise<OfferSettings> {
  await ctx.saveSetting(KEY, input)
  await ctx.audit('ordering.offer_saved', { details: { ...input, channels: { ...input.channels } } })
  await ctx.live('ordering')
  return input
}

/** Letters and digits nobody mixes up when typing from paper. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
const newCode = () => Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

const shopUrl = async (ctx: Ctx) => `${await guestBase(ctx)}/order/${ctx.branch}`

/** A changed offer is a new one, which a guest who took the last may take again. */
const offerKey = (ctx: Ctx, offer: OfferSettings) =>
  ctx.keyedHash(`ordering.offer:${offer.percentBp}:${offer.textEn}:${offer.textAr}`)

/** Gives an order its slip as it goes to the kitchen, once, where the branch hands them out. */
export async function issueOffer(ctx: Ctx, payload: EventPayload<'ordering.lines_sent'>): Promise<void> {
  const offer = await offerSettings(ctx)
  const channel = payload.channel as keyof OfferSettings['channels']
  if (!offer.enabled || !offer.channels[channel]) return
  if ((await tableIdsOf(ctx, payload.orderId)).length > 0) return
  const order = await ctx.tx
    .selectFrom('ordering.guestOrder')
    .select(['number', 'practice'])
    .where('id', '=', payload.orderId)
    .executeTakeFirst()
  if (!order || order.practice) return
  const code = newCode()
  const expiresOn = addDays(localDate(ctx.now), offer.validDays)
  const added = await ctx.tx
    .insertInto('ordering.offerCode')
    .values({
      id: sql<string>`platform.stable_id('ordering.offer', ${ctx.companyId}::text, ${payload.orderId}::text)`,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      code,
      orderId: payload.orderId,
      percentBp: offer.percentBp,
      minOrderFils: offer.minOrderFils,
      issuedAt: ctx.now.toISOString(),
      expiresOn,
      offerKey: await offerKey(ctx, offer),
    })
    .onConflict((c) => c.doNothing())
    .returning('id')
    .executeTakeFirst()
  if (!added) return
  await ctx.emit('ordering.offer_issued', {
    orderId: payload.orderId,
    orderNumber: order.number,
    code,
    percentBp: offer.percentBp,
    minOrderFils: offer.minOrderFils,
    expiresOn,
    textEn: offer.textEn,
    textAr: offer.textAr,
    shopUrl: await shopUrl(ctx),
  })
}

export async function offerSlip(ctx: Ctx, orderId: string): Promise<OfferSlip> {
  if (!ctx.can('ordering.take_orders') && !ctx.can('ordering.run_kitchen')) {
    ctx.require('ordering.take_orders')
  }
  const row = await ctx.tx
    .selectFrom('ordering.offerCode as c')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'c.orderId')
    .select(['o.number', 'c.code', 'c.percentBp', 'c.minOrderFils', 'c.expiresOn'])
    .where('c.orderId', '=', orderId)
    .where('c.branchId', '=', ctx.branch)
    .executeTakeFirst()
  if (!row) throw notFound('Slip')
  const { textEn, textAr } = await offerSettings(ctx)
  return {
    orderNumber: row.number,
    code: row.code,
    percentBp: row.percentBp,
    minOrderFils: row.minOrderFils,
    expiresOn: row.expiresOn,
    textEn,
    textAr,
    shopUrl: await shopUrl(ctx),
  }
}

/** The code as somebody may type it from paper. */
const typed = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '')

/** A code that can still be used in this branch, locked so that two phones cannot both use it. */
export async function usableCode(ctx: Ctx, code: string) {
  const row = await ctx.tx
    .selectFrom('ordering.offerCode')
    .selectAll()
    .where('code', '=', typed(code))
    .where('branchId', '=', ctx.branch)
    .forUpdate()
    .executeTakeFirst()
  if (!row) throw invalid('offer_unknown', 'We do not know this code')
  if (row.redeemedOrderId) throw conflict('offer_used', 'This code has been used')
  if (row.expiresOn < localDate(ctx.now)) throw conflict('offer_expired', 'This code has run out')
  return row
}

/** Takes the offer off the dishes of a new online order. Delivery is not discounted. */
export async function redeemOffer(
  ctx: Ctx,
  input: { code: string; phone: string; orderId: string; lineIds: string[]; goodsFils: number },
): Promise<void> {
  // One lock for the number, so that it cannot take the same offer twice at once.
  await ctx.lock(`ordering.offer_guest:${input.phone}`)
  const row = await usableCode(ctx, input.code)
  if (input.goodsFils < row.minOrderFils) {
    throw conflict('offer_minimum', 'The order is below what this code asks for', { fils: row.minOrderFils })
  }
  const guestHash = await ctx.keyedHash(`ordering.offer_guest:${input.phone}`)
  const before = await ctx.tx
    .selectFrom('ordering.offerCode')
    .select('id')
    .where('branchId', '=', ctx.branch)
    .where('offerKey', '=', row.offerKey)
    .where('guestHash', '=', guestHash)
    .executeTakeFirst()
  if (before) throw conflict('offer_once', 'This offer was already used with your number')
  const lines = await ctx.tx
    .selectFrom('ordering.orderLine')
    .select(['id', 'grossFils'])
    .where('id', 'in', input.lineIds)
    .where('noDiscounts', '=', false)
    .execute()
  const ours = await offerDiscountIds(ctx, input.orderId)
  const standing = (
    await ctx.tx
      .selectFrom('ordering.discount')
      .select(['id', 'lineId', 'value'])
      .where('orderId', '=', input.orderId)
      .where('removedAt', 'is', null)
      .execute()
  ).filter((d) => ours.has(d.id))
  let off = 0
  let better = false
  for (const line of lines) {
    if (line.grossFils === 0) continue
    // One discount for a dish. The one that already takes more off stays, and the two never add up.
    const slip = lineDiscount(line.grossFils, { lineId: line.id, kind: 'percent', value: row.percentBp })
    if (standing.some((d) => d.lineId === line.id && d.value >= slip)) {
      better = true
      continue
    }
    // The guest holds the slip, so this is not a discount a member of staff gives within a limit.
    await addDiscount(
      ctx,
      input.orderId,
      { lineId: line.id, kind: 'percent', value: row.percentBp, reason: `Code ${row.code}` },
      { paidFor: true },
    )
    off += lineDiscount(line.grossFils, { lineId: line.id, kind: 'percent', value: row.percentBp })
  }
  // Nothing would change, so the code is kept for another day.
  if (off === 0 && better) {
    throw conflict('offer_not_better', 'Your order already has a better offer. Keep the code for next time')
  }
  await ctx.tx
    .updateTable('ordering.offerCode')
    .set({
      redeemedOrderId: input.orderId,
      redeemedAt: ctx.now.toISOString(),
      guestHash,
      discountFils: off,
      salesFils: input.goodsFils - off,
    })
    .where('id', '=', row.id)
    .execute()
}

/** An order that was cancelled used nothing: its code can be used again. */
export async function releaseOffer(ctx: Ctx, orderId: string): Promise<void> {
  await ctx.tx
    .updateTable('ordering.offerCode')
    .set({ redeemedOrderId: null, redeemedAt: null, guestHash: null, discountFils: null, salesFils: null })
    .where('redeemedOrderId', '=', orderId)
    .execute()
}

export async function offerReport(ctx: Ctx, range: { from: string; to: string }): Promise<OfferReport> {
  const rows = await ctx.tx
    .selectFrom('ordering.offerCode as c')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'c.orderId')
    .leftJoin('ordering.guestOrder as r', 'r.id', 'c.redeemedOrderId')
    .select([
      'c.id',
      'c.code',
      'c.issuedAt',
      'c.expiresOn',
      'c.redeemedAt',
      'c.discountFils',
      'c.salesFils',
      'o.number as orderNumber',
      'r.number as redeemedOrderNumber',
    ])
    .where('c.branchId', '=', ctx.branch)
    // The day on the venue's clock.
    .where(
      sql<boolean>`(c.issued_at at time zone 'Asia/Dubai')::date between ${range.from}::date and ${range.to}::date`,
    )
    .orderBy('c.issuedAt', 'desc')
    .limit(5_000)
    .execute()
  return {
    issued: rows.length,
    redeemed: rows.filter((r) => r.redeemedAt).length,
    discountFils: rows.reduce((s, r) => s + (r.discountFils ?? 0), 0),
    salesFils: rows.reduce((s, r) => s + (r.salesFils ?? 0), 0),
    rows: rows.map((r) => ({
      id: r.id,
      code: r.code,
      issuedOn: localDate(new Date(r.issuedAt)),
      orderNumber: r.orderNumber,
      expiresOn: r.expiresOn,
      redeemedOn: r.redeemedAt ? localDate(new Date(r.redeemedAt)) : null,
      redeemedOrderNumber: r.redeemedOrderNumber,
      discountFils: r.discountFils,
      salesFils: r.salesFils,
    })),
  }
}
