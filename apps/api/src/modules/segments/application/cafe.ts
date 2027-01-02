import type { Order } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { ingredientIndex, recordUsage } from '../../stock/index.ts'
import { optionText, optionTextAr } from './tickets.ts'
import { CAFE, requireVenue, tradingDay } from './venue.ts'

/** One label for each drink that was sent; cancelled drinks lose theirs. */
export async function updateCups(ctx: Ctx, order: Order): Promise<void> {
  const drinks = order.lines.filter((l) => l.type === 'drink' && l.soldBy === 'portion')
  const live = drinks.filter((l) => l.state === 'sent')
  const gone = drinks.filter((l) => l.state === 'cancelled' || l.state === 'removed')
  if (gone.length) {
    await ctx.tx
      .deleteFrom('segments.cup')
      .where(
        'lineId',
        'in',
        gone.map((l) => l.id),
      )
      .where('madeAt', 'is', null)
      .execute()
  }
  const total = live.reduce((s, l) => s + Math.ceil(l.qty / 1_000), 0)
  let position = 0
  for (const line of live) {
    for (let i = 0; i < Math.ceil(line.qty / 1_000); i++) {
      position += 1
      await ctx.tx
        .insertInto('segments.cup')
        .values({
          id: ctx.newId(),
          companyId: ctx.companyId,
          branchId: ctx.branch,
          orderId: order.id,
          orderNumber: order.number,
          lineId: line.id,
          position: i,
          ofTotal: total,
          name: order.customerName,
          drink: line.name,
          drinkAr: line.nameAr,
          options: optionText(line),
          optionsAr: optionTextAr(line),
          note: line.note,
          createdAt: ctx.now.toISOString(),
        })
        .onConflict((c) => c.columns(['companyId', 'lineId', 'position']).doUpdateSet({ ofTotal: total }))
        .execute()
    }
  }
  if (position || gone.length) await ctx.live('segments', { id: order.id })
}

export async function listCups(ctx: Ctx) {
  await requireVenue(ctx, CAFE)
  const rows = await ctx.tx
    .selectFrom('segments.cup')
    .select([
      'id',
      'orderId',
      'orderNumber',
      'name',
      'drink',
      'drinkAr',
      'options',
      'optionsAr',
      'note',
      'ofTotal as of',
      'createdAt',
    ])
    .where('branchId', '=', ctx.branch)
    .where('madeAt', 'is', null)
    // A label nobody ticked off yesterday is not today's work.
    .where('createdAt', '>', new Date(ctx.now.getTime() - 12 * 3_600_000).toISOString())
    // The order guests ordered in, whenever the label itself was made.
    .orderBy('orderNumber')
    .orderBy('id')
    // A rush of sixty orders is some hundred and fifty drinks.
    .limit(400)
    .execute()
  const seen = new Map<string, number>()
  return rows.map((r) => {
    const index = (seen.get(r.orderId) ?? 0) + 1
    seen.set(r.orderId, index)
    return { ...r, index }
  })
}

export async function nameOrder(ctx: Ctx, orderId: string, input: { name: string }) {
  await requireVenue(ctx, CAFE)
  await ctx.tx
    .updateTable('segments.cup')
    .set({ name: input.name || null })
    .where('orderId', '=', orderId)
    .where('branchId', '=', ctx.branch)
    .execute()
  await ctx.live('segments', { id: orderId })
  return { ok: true as const }
}

export async function cupMade(ctx: Ctx, id: string) {
  await requireVenue(ctx, CAFE)
  await ctx.tx
    .updateTable('segments.cup')
    .set({ madeAt: ctx.now.toISOString() })
    .where('id', '=', id)
    .where('branchId', '=', ctx.branch)
    .where('madeAt', 'is', null)
    .execute()
  await ctx.live('segments', { id })
  return { ok: true as const }
}

export async function coffees(ctx: Ctx) {
  await requireVenue(ctx, CAFE)
  const all = await ingredientIndex(ctx)
  const today = await ctx.tx
    .selectFrom('segments.calibration')
    .select(['id', 'at', 'byName as by', 'ingredientId', 'qty', 'shots'])
    .where('branchId', '=', ctx.branch)
    .where('businessDay', '=', await tradingDay(ctx))
    .orderBy('at', 'desc')
    .execute()
  const names = new Map(all.map((i) => [i.id, i.name]))
  return {
    ingredients: all.map((i) => ({ id: i.id, name: i.name, nameAr: i.nameAr })),
    today: today.map(({ ingredientId, ...c }) => ({ ...c, ingredient: names.get(ingredientId) ?? '' })),
  }
}

/** Coffee ground to set the grinder is waste: it leaves stock and is booked like any other. */
export async function calibrate(
  ctx: Ctx,
  id: string,
  input: { ingredientId: string; qty: number; shots: number },
) {
  await requireVenue(ctx, CAFE)
  await ctx.lock(`segments.calibration:${id}`)
  const before = await ctx.tx
    .selectFrom('segments.calibration')
    .select('id')
    .where('id', '=', id)
    .executeTakeFirst()
  if (before) return { ok: true as const }
  if ((await ingredientIndex(ctx, [input.ingredientId])).length === 0) throw notFound('Ingredient')
  await recordUsage(ctx, {
    kind: 'waste',
    ingredientId: input.ingredientId,
    qty: input.qty,
    reason: 'other',
    note: `Grinder setting, ${input.shots} shots`,
  })
  await ctx.tx
    .insertInto('segments.calibration')
    .values({
      id,
      companyId: ctx.companyId,
      branchId: ctx.branch,
      ...input,
      at: ctx.now.toISOString(),
      byName: ctx.actor.name,
      businessDay: await tradingDay(ctx),
    })
    .execute()
  await ctx.live('segments', { id })
  return { ok: true as const }
}
