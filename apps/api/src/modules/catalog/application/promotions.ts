import type {
  Branch,
  Channel,
  PromotionInput,
  PromotionKind,
  PromotionRow,
  WeeklySchedule,
} from '@mubinflow/contracts'
import { localDate } from '@mubinflow/core'
import { isDrinkOffer, menuRules } from '@mubinflow/uae-rules'
import type { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { json } from '../../../platform/db.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { recipeMarks } from '../../../platform/recipe-marks.ts'
import { getBranch, listBranches } from '../../identity/index.ts'
import { appliesHere } from '../domain/pricing.ts'
import { applyPromotions, type Promotion } from '../domain/promotions.ts'
import { assertBranches, blankToNull, lockMenus, menuChanged } from './shared.ts'

const ENDED_STILL_COUNTS_MS = 31 * 86_400_000

const rows = (ctx: Ctx) => ctx.tx.selectFrom('catalog.promotion').selectAll()

type OfferTerms = {
  kind: string
  buyItemIds: readonly string[]
  getItemIds: readonly string[]
  percentOff: number
  amountOff: number | null
}

/** The offers among these that a branch with the single-drinks rule may not give. */
async function drinkOffers<T extends OfferTerms>(ctx: Ctx, offers: readonly T[]): Promise<Set<T>> {
  const ids = [...new Set(offers.flatMap((o) => [...o.buyItemIds, ...o.getItemIds]))]
  // A coupon with nothing named reaches every drink too.
  const drinks = await ctx.tx
    .selectFrom('catalog.item')
    .select('id')
    .where((eb) => eb.or([eb('containsAlcohol', '=', true), eb('type', '=', 'alcohol')]))
    .where('id', 'in', ids.length > 0 ? ids : [null])
    .execute()
  const recipes = (await recipeMarks(ctx)).items
  const alcohol = new Set([...drinks.map((d) => d.id), ...ids.filter((id) => recipes.get(id)?.alcohol)])
  return new Set(
    offers.filter((o) =>
      isDrinkOffer({
        buysAlcohol: o.kind !== 'coupon' && o.buyItemIds.some((id) => alcohol.has(id)),
        getsAlcohol: o.getItemIds.some((id) => alcohol.has(id)),
        percentOff: o.percentOff,
        amountOff: o.amountOff,
      }),
    ),
  )
}

/** Abu Dhabi: no free drinks and not several for one price, however they would be given. */
export async function singleDrinksHere(ctx: Ctx): Promise<boolean> {
  return singleDrinks(await getBranch(ctx, ctx.branch), localDate(ctx.now))
}

const singleDrinks = (branch: { emirate: Branch['emirate']; insideHotel: boolean }, day: string) =>
  menuRules(branch, day).some((r) => r.requirement === 'single_drinks')

/** How often each offer has been given, in all and today, leaving out one order. */
async function usage(ctx: Ctx, exceptOrderId?: string) {
  // Older terms count towards the offer that replaced them.
  let query = ctx.tx
    .selectFrom('catalog.promotionUse as u')
    .innerJoin('catalog.promotion as p', 'p.id', 'u.promotionId')
    .select((eb) => [
      eb.fn.coalesce('p.replacedBy', 'p.id').as('promotionId'),
      eb.fn.sum<string>('u.times').as('total'),
      eb.fn
        .sum<string>(
          eb.case().when('u.usedOn', '=', localDate(ctx.now)).then(eb.ref('u.times')).else(0).end(),
        )
        .as('today'),
    ])
    .groupBy((eb) => eb.fn.coalesce('p.replacedBy', 'p.id'))
  if (exceptOrderId) query = query.where('u.orderId', '!=', exceptOrderId)
  return new Map(
    (await query.execute()).map((u) => [u.promotionId, { total: Number(u.total), today: Number(u.today) }]),
  )
}

export async function listPromotions(ctx: Ctx): Promise<PromotionRow[]> {
  const used = await usage(ctx)
  const offers = await rows(ctx).where('replacedBy', 'is', null).orderBy('status').orderBy('name').execute()
  return offers.map((r) => ({
    id: r.id,
    name: r.name,
    nameAr: r.nameAr,
    kind: r.kind as PromotionKind,
    buyItemIds: r.buyItemIds,
    buyQty: r.buyQty,
    getItemIds: r.getItemIds,
    getQty: r.getQty,
    percentOff: r.percentOff,
    amountOff: r.amountOff,
    code: r.code,
    maxPerOrder: r.maxPerOrder,
    maxPerDay: r.maxPerDay,
    maxTotal: r.maxTotal,
    stackable: r.stackable,
    priority: r.priority,
    branchIds: r.branchIds,
    channels: r.channels as Channel[],
    schedule: r.schedule as WeeklySchedule | null,
    status: r.status,
    used: used.get(r.id)?.total ?? 0,
  }))
}

/** Everything that decides what an offer gives. A new name changes nothing anybody pays. */
function termsOf(p: Record<string, unknown>): string {
  const keys = ['kind', 'buyItemIds', 'buyQty', 'getItemIds', 'getQty', 'percentOff', 'amountOff', 'code']
  const limits = ['maxPerOrder', 'maxPerDay', 'maxTotal', 'stackable', 'priority', 'branchIds', 'channels']
  const schedule = p.schedule as WeeklySchedule | null
  return JSON.stringify([
    ...[...keys, ...limits].map((k) => p[k]),
    schedule &&
      [schedule.days, schedule.from, schedule.to, schedule.startsOn, schedule.endsOn].map((x) => x ?? null),
  ])
}

export async function savePromotion(ctx: Ctx, id: string, input: z.output<typeof PromotionInput>) {
  await lockMenus(ctx)
  if (input.branchIds) await assertBranches(ctx, input.branchIds)
  const code = blankToNull(input.code)?.toUpperCase() ?? null
  if (code) {
    const taken = await ctx.tx
      .selectFrom('catalog.promotion')
      .select('id')
      .where('code', '=', code)
      .where('status', '=', 'active')
      .where('id', '!=', id)
      .executeTakeFirst()
    if (taken) throw invalid('code_taken', 'Another offer already has this code')
  }
  const reached = (await listBranches(ctx)).filter(
    (b) => b.status !== 'closed' && (!input.branchIds || input.branchIds.includes(b.id)),
  )
  if (reached.some((b) => singleDrinks(b, localDate(ctx.now)))) {
    const offer = { ...input, amountOff: input.kind === 'coupon' ? input.amountOff : null }
    if ((await drinkOffers(ctx, [offer])).size > 0) {
      throw invalid('alcohol_offer', 'Free drinks and several drinks for one price are not allowed here')
    }
  }
  const values = {
    name: input.name,
    nameAr: blankToNull(input.nameAr),
    kind: input.kind,
    buyItemIds: input.kind === 'coupon' ? [] : input.buyItemIds,
    buyQty: input.buyQty,
    getItemIds: input.getItemIds,
    getQty: input.getQty,
    percentOff: input.percentOff,
    amountOff: input.kind === 'coupon' ? input.amountOff : null,
    code,
    maxPerOrder: input.maxPerOrder,
    maxPerDay: input.maxPerDay,
    maxTotal: input.maxTotal,
    stackable: input.stackable,
    priority: input.priority,
    branchIds: input.branchIds,
    channels: input.channels,
    schedule: input.schedule ? json(input.schedule) : null,
    status: 'active' as const,
  }
  const before = await rows(ctx).where('id', '=', id).executeTakeFirst()
  // New terms count from now. What was ordered under the old ones keeps them.
  const changed =
    before?.status === 'active' && termsOf(before) !== termsOf({ ...values, schedule: input.schedule })
  if (before && changed) {
    const {
      id: _,
      createdAt,
      updatedAt,
      rowVersion,
      rowNode,
      schedule,
      ...old
    } = before as typeof before & Record<string, unknown>
    await ctx.tx
      .insertInto('catalog.promotion')
      .values({
        ...old,
        id: ctx.newId(),
        schedule: schedule ? json(schedule) : null,
        status: 'archived',
        endedAt: ctx.now.toISOString(),
        replacedBy: id,
      })
      .execute()
  }
  const since = changed || before?.status === 'archived' ? ctx.now.toISOString() : (before?.since ?? null)
  await ctx.tx
    .insertInto('catalog.promotion')
    .values({ id, companyId: ctx.companyId, ...values, since })
    .onConflict((c) => c.column('id').doUpdateSet({ ...values, since, endedAt: null }))
    .execute()
  await ctx.audit('catalog.offer_saved', { entity: 'promotion', entityId: id, details: { name: input.name } })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

export async function archivePromotion(ctx: Ctx, id: string) {
  await lockMenus(ctx)
  const row = await ctx.tx
    .updateTable('catalog.promotion')
    .set({ status: 'archived', endedAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .returning('name')
    .executeTakeFirst()
  if (!row) throw notFound('Offer')
  await ctx.audit('catalog.offer_ended', { entity: 'promotion', entityId: id, details: { name: row.name } })
  await menuChanged(ctx, id)
  return { ok: true as const }
}

/** The coupon somebody typed, if this branch has one by that code. Null: the code is not a coupon. */
export async function couponByCode(ctx: Ctx, typed: string) {
  const offer = await rows(ctx)
    .where('code', '=', typed.trim().toUpperCase())
    .where('status', '=', 'active')
    .executeTakeFirst()
  if (!offer || (offer.branchIds && !offer.branchIds.includes(ctx.branch))) return null
  return { percentBp: offer.amountOff === null ? offer.percentOff : 0, amountFils: offer.amountOff }
}

/** Keeps a code typed on an order, if an offer here knows it. */
export async function addOrderCode(ctx: Ctx, orderId: string, typed: string): Promise<void> {
  const code = typed.trim().toUpperCase()
  if (!(await couponByCode(ctx, code))) throw invalid('code_unknown', 'No offer has this code')
  await ctx.tx
    .insertInto('catalog.orderCode')
    .values({ id: ctx.newId(), companyId: ctx.companyId, branchId: ctx.branch, orderId, code })
    .onConflict((c) => c.columns(['branchId', 'orderId', 'code']).doNothing())
    .execute()
}

export interface OfferLine {
  id: string
  menuItemId: string
  qty: number
  grossFils: number
  /** When it was ordered: an offer counts for what was ordered while it was on. */
  at: Date
}

export interface OfferDiscount {
  lineId: string
  amountFils: number
  /** The offers behind it, for the bill. */
  names: string[]
  promotionIds: string[]
}

/** What the offers take off this order now, with the number of times each is given. */
export async function offersFor(
  ctx: Ctx,
  order: { id: string; channel: Channel },
  lines: readonly OfferLine[],
): Promise<{ discounts: OfferDiscount[]; times: Map<string, number> }> {
  const none = { discounts: [], times: new Map<string, number>() }
  if (lines.length === 0) return none
  // Those on now, and those that ended while something here could still have been ordered under them.
  const first = new Date(Math.min(...lines.map((l) => l.at.getTime()))).toISOString()
  let active = await rows(ctx)
    .where((eb) => eb.or([eb('status', '=', 'active'), eb('endedAt', '>', first)]))
    .execute()
  if (singleDrinks(await getBranch(ctx), localDate(ctx.now))) {
    const banned = await drinkOffers(ctx, active)
    active = active.filter((p) => !banned.has(p))
  }
  if (active.length === 0) return none
  // Caps are counted under one lock, so that two tills cannot both give the last one.
  if (active.some((p) => p.maxPerDay !== null || p.maxTotal !== null))
    await ctx.lock('catalog.promotion_caps')
  const used = await usage(ctx, order.id)
  const byId = new Map(active.map((p) => [p.id, p]))
  const promotions: Promotion[] = active.map((p) => {
    const family = p.replacedBy ?? p.id
    const before = used.get(family) ?? { total: 0, today: 0 }
    const left = [
      p.maxPerOrder,
      p.maxPerDay === null ? null : p.maxPerDay - before.today,
      p.maxTotal === null ? null : p.maxTotal - before.total,
    ].filter((n): n is number => n !== null)
    return {
      ...p,
      kind: p.kind as PromotionKind,
      family,
      timesLeft: left.length ? Math.max(0, Math.min(...left)) : null,
    }
  })
  const codes = await ctx.tx
    .selectFrom('catalog.orderCode')
    .select('code')
    .where('orderId', '=', order.id)
    .execute()
  const given = applyPromotions(
    lines.map((line) => ({
      ...line,
      onFor: (id) => {
        const p = byId.get(id)
        const at = line.at.toISOString()
        return Boolean(
          p &&
            (!p.since || at >= new Date(p.since).toISOString()) &&
            (!p.endedAt || at < new Date(p.endedAt).toISOString()) &&
            appliesHere(
              { branchIds: p.branchIds, channels: p.channels, schedule: p.schedule as WeeklySchedule | null },
              { branchId: ctx.branch, channel: order.channel, at: line.at },
            ),
        )
      },
    })),
    promotions,
    codes.map((c) => c.code),
  )
  return {
    discounts: [...given.lines].map(([lineId, x]) => ({
      lineId,
      amountFils: x.amountFils,
      names: [...x.promotionIds].map((id) => byId.get(id)?.name ?? ''),
      promotionIds: [...x.promotionIds],
    })),
    times: given.times,
  }
}

/** The discounts of an order that offers made. */
export async function offersMayMatter(ctx: Ctx, orderId: string): Promise<boolean> {
  // An offer that has ended still holds for what was ordered under it, so look well past the longest open bill.
  const since = new Date(ctx.now.getTime() - ENDED_STILL_COUNTS_MS).toISOString()
  const { matters } = await ctx.tx
    .selectNoFrom((eb) =>
      eb
        .or([
          eb.exists(
            eb
              .selectFrom('catalog.promotion')
              .select('id')
              .where((w) => w.or([w('status', '=', 'active'), w('endedAt', '>', since)])),
          ),
          eb.exists(eb.selectFrom('catalog.promotionUse').select('id').where('orderId', '=', orderId)),
        ])
        .as('matters'),
    )
    .executeTakeFirstOrThrow()
  return Boolean(matters)
}

export async function offerDiscountIds(ctx: Ctx, orderId: string): Promise<Set<string>> {
  const uses = await ctx.tx
    .selectFrom('catalog.promotionUse')
    .select('discountIds')
    .where('orderId', '=', orderId)
    .execute()
  return new Set(uses.flatMap((u) => u.discountIds))
}

/** Writes down what was given on an order. Offers no longer on it count zero times. */
export async function recordUses(
  ctx: Ctx,
  orderId: string,
  uses: readonly { promotionId: string; times: number; discountIds: string[] }[],
): Promise<void> {
  await ctx.tx
    .updateTable('catalog.promotionUse')
    .set({ times: 0, discountIds: [] })
    .where('orderId', '=', orderId)
    .execute()
  for (const use of uses) {
    const values = { times: use.times, discountIds: use.discountIds, usedOn: localDate(ctx.now) }
    await ctx.tx
      .insertInto('catalog.promotionUse')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: ctx.branch,
        orderId,
        promotionId: use.promotionId,
        ...values,
      })
      .onConflict((c) => c.columns(['branchId', 'orderId', 'promotionId']).doUpdateSet(values))
      .execute()
  }
}
