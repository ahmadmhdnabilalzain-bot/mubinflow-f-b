import type { CateringCosts, QuoteLine } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { conflict, invalid, notFound } from '../../../platform/errors.ts'
import { jobCost, jobNeeds, useForJob } from '../../stock/index.ts'
import { feeProfile } from '../../tax/index.ts'
import { CATERING, requireVenue, tradingDay } from './venue.ts'

async function eventAndQuote(ctx: Ctx, eventId: string, lock: boolean) {
  let query = ctx.tx
    .selectFrom('segments.event')
    .selectAll()
    .where('id', '=', eventId)
    .where('branchId', '=', ctx.branch)
  if (lock) query = query.forUpdate()
  const event = await query.executeTakeFirst()
  if (!event) throw notFound('Event')
  // The accepted quotation, or while nothing is accepted yet, the newest one.
  let quotes = ctx.tx
    .selectFrom('segments.quote')
    .select(['lines', 'totalFils'])
    .where('eventId', '=', eventId)
    .orderBy('version', 'desc')
  if (event.acceptedVersion) quotes = quotes.where('version', '=', event.acceptedVersion)
  const quote = await quotes.limit(1).executeTakeFirst()
  const lines = (quote?.lines ?? []) as unknown as QuoteLine[]
  const dishes = lines.flatMap((l) =>
    l.menuItemId ? [{ quoteLineId: l.id, menuItemId: l.menuItemId, qty: l.qty * 1_000 }] : [],
  )
  return { event, quote, dishes }
}

export async function eventCosts(ctx: Ctx, eventId: string): Promise<CateringCosts> {
  await requireVenue(ctx, CATERING)
  const { event, quote, dishes } = await eventAndQuote(ctx, eventId, false)
  const needs = await jobNeeds(ctx, dishes)
  const used = event.goodsTakenAt ? await jobCost(ctx, event.goodsLineIds) : null
  const { vatBp } = await feeProfile(ctx, { channel: 'phone' })
  const netSalesFils = Math.round(((quote?.totalFils ?? 0) * 10_000) / (10_000 + vatBp))
  // Before the goods leave, what they are expected to cost; afterwards what they did cost.
  const ingredientCostFils = used?.costFils ?? needs.costFils
  return {
    ingredients: needs.lines.map(({ costFils: _c, ...l }) => l),
    dishesWithoutRecipe: needs.withoutRecipe.length,
    goodsTakenAt: event.goodsTakenAt,
    netSalesFils,
    ingredientCostFils,
    costIncomplete: used ? used.incomplete : needs.withoutRecipe.length > 0,
    otherCostFils: event.otherCostFils,
    profitFils: netSalesFils - ingredientCostFils - event.otherCostFils,
  }
}

/** The goods leave the store room, once. Their cost goes to the books as food cost of the day. */
export async function takeGoods(ctx: Ctx, eventId: string) {
  await requireVenue(ctx, CATERING)
  const { event, dishes } = await eventAndQuote(ctx, eventId, true)
  if (event.goodsTakenAt) return eventCosts(ctx, eventId)
  if (event.status !== 'accepted' && event.status !== 'done') {
    throw conflict('not_accepted', 'First the client has to accept a quotation')
  }
  if (dishes.length === 0) throw invalid('no_dishes', 'No line of the quotation is a dish from the menu')
  const lines = []
  for (const dish of dishes) {
    const { rows } = await sql<{ id: string }>`
      select platform.stable_id(${eventId}::text, ${dish.quoteLineId}::text) as id`.execute(ctx.tx)
    lines.push({
      lineId: (rows[0] as { id: string }).id,
      menuItemId: dish.menuItemId,
      qty: dish.qty,
      options: [],
    })
  }
  await useForJob(ctx, {
    orderId: eventId,
    channel: 'phone',
    guestId: null,
    tableIds: [],
    businessDay: await tradingDay(ctx),
    lines,
  })
  await ctx.tx
    .updateTable('segments.event')
    .set({ goodsTakenAt: ctx.now.toISOString(), goodsLineIds: lines.map((l) => l.lineId) })
    .where('id', '=', eventId)
    .execute()
  await ctx.audit('segments.event_goods_taken', { entity: 'catering_event', entityId: eventId })
  await ctx.live('segments', { id: eventId })
  return eventCosts(ctx, eventId)
}

export async function setOtherCost(ctx: Ctx, eventId: string, input: { otherCostFils: number }) {
  await requireVenue(ctx, CATERING)
  await eventAndQuote(ctx, eventId, true)
  await ctx.tx
    .updateTable('segments.event')
    .set({ otherCostFils: input.otherCostFils })
    .where('id', '=', eventId)
    .execute()
  await ctx.audit('segments.event_cost_set', { entity: 'catering_event', entityId: eventId, details: input })
  await ctx.live('segments', { id: eventId })
  return eventCosts(ctx, eventId)
}
