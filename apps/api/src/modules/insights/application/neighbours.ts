import type { NeighbourDish, NeighbourPriceInput } from '@mubinflow/contracts'
import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { itemIndex, sellableMenu } from '../../catalog/index.ts'
import { median } from '../domain/seats.ts'
import { branchesFor } from './access.ts'
import { tradingDay } from './signals.ts'

const OLD_AFTER_DAYS = 182

export async function neighbourPrices(ctx: Ctx, branchId: string): Promise<NeighbourDish[]> {
  await branchesFor(ctx, 'insights.view', branchId)
  const rows = await ctx.tx
    .selectFrom('insights.neighbourPrice')
    .selectAll()
    .where('branchId', '=', branchId)
    .where('removed', '=', false)
    .orderBy('seenOn', 'desc')
    .orderBy('id', 'desc')
    .execute()
  if (rows.length === 0) return []
  const today = await tradingDay(ctx, branchId)
  const here = ctx.inBranch(branchId)
  // The price on this branch's menu, as a guest at a table would pay it.
  const ours = new Map(
    (await sellableMenu(here, { channel: 'waiter' })).items.map((i) => [i.id, i.priceFils]),
  )
  const names = new Map((await itemIndex(ctx)).map((i) => [i.id, i]))
  return [...Map.groupBy(rows, (r) => r.itemId)]
    .map(([itemId, noted]) => {
      // The newest price of each place: what it asked before is history.
      const newest = new Map<string, (typeof noted)[number]>()
      for (const r of noted) {
        const key = r.place.trim().toLocaleLowerCase()
        if (!newest.has(key)) newest.set(key, r)
      }
      const places = [...newest.values()].sort((a, b) => a.priceFils - b.priceFils)
      const middleFils = Math.round(median(places.map((p) => p.priceFils)))
      const oursFils = ours.get(itemId) ?? null
      return {
        itemId,
        name: names.get(itemId)?.name ?? '',
        nameAr: names.get(itemId)?.nameAr ?? null,
        oursFils,
        middleFils,
        overBp: oursFils === null ? null : Math.round(((oursFils - middleFils) * 10_000) / middleFils),
        places: places.map((p) => ({
          id: p.id,
          place: p.place,
          priceFils: p.priceFils,
          seenOn: p.seenOn,
          old: p.seenOn < addDays(today, -OLD_AFTER_DAYS),
        })),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

export async function noteNeighbour(ctx: Ctx, id: string, input: NeighbourPriceInput): Promise<void> {
  await branchesFor(ctx, 'insights.plan', input.branchId)
  if (!(await itemIndex(ctx)).some((i) => i.id === input.itemId)) throw notFound('Dish')
  const existing = await ctx.tx
    .selectFrom('insights.neighbourPrice')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (existing) ctx.inBranch(existing.branchId).require('insights.plan')
  const values = {
    branchId: input.branchId,
    itemId: input.itemId,
    place: input.place,
    priceFils: input.priceFils,
    seenOn: input.seenOn,
    removed: false,
  }
  await ctx.tx
    .insertInto('insights.neighbourPrice')
    .values({ id, companyId: ctx.companyId, ...values })
    .onConflict((c) => c.column('id').doUpdateSet(values))
    .execute()
}

export async function removeNeighbour(ctx: Ctx, id: string): Promise<void> {
  const row = await ctx.tx
    .selectFrom('insights.neighbourPrice')
    .select('branchId')
    .where('id', '=', id)
    .executeTakeFirst()
  if (!row) throw notFound('Price')
  ctx.inBranch(row.branchId).require('insights.plan')
  await ctx.tx.updateTable('insights.neighbourPrice').set({ removed: true }).where('id', '=', id).execute()
}
