/** The market price of the day, for each branch: fish by the catch, and the like. */
import type { DayPrice, SoldBy } from '@mubinflow/contracts'
import { businessDay } from '@mubinflow/core'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { notFound } from '../../../platform/errors.ts'
import { getBranch } from '../../identity/index.ts'

const today = async (ctx: Ctx) => businessDay(ctx.now, (await getBranch(ctx)).closingHour)

export async function dayPrices(ctx: Ctx): Promise<DayPrice[]> {
  const day = await today(ctx)
  const rows = await ctx.tx
    .selectFrom('catalog.item as i')
    .leftJoin('catalog.dayPrice as p', (join) =>
      join.onRef('p.itemId', '=', 'i.id').on('p.branchId', '=', ctx.branch).on('p.businessDay', '=', day),
    )
    .select(['i.id', 'i.name', 'i.nameAr', 'i.soldBy', 'i.priceUnit', 'i.notInBranches', 'p.priceFils'])
    .where('i.status', '=', 'active')
    .where('i.marketPrice', '=', true)
    .orderBy('i.name')
    .execute()
  return rows
    .filter((r) => !r.notInBranches.includes(ctx.branch))
    .map((r) => ({
      itemId: r.id,
      name: r.name,
      nameAr: r.nameAr,
      soldBy: r.soldBy as SoldBy,
      priceUnit: r.priceUnit as DayPrice['priceUnit'],
      priceFils: r.priceFils,
    }))
}

export async function setDayPrice(ctx: Ctx, input: { itemId: string; priceFils: number | null }) {
  const item = await ctx.tx
    .selectFrom('catalog.item')
    .select(['name', 'marketPrice'])
    .where('id', '=', input.itemId)
    .executeTakeFirst()
  if (!item?.marketPrice) throw notFound('Item')
  const day = await today(ctx)
  const branchId = ctx.branch
  await ctx.lock(`catalog.day_price:${branchId}:${input.itemId}`)
  if (input.priceFils === null) {
    await ctx.tx
      .deleteFrom('catalog.dayPrice')
      .where('branchId', '=', branchId)
      .where('itemId', '=', input.itemId)
      .where('businessDay', '=', day)
      .execute()
  } else {
    await ctx.tx
      .insertInto('catalog.dayPrice')
      .values({
        id: sql<string>`platform.stable_id('catalog.day_price', ${branchId}::text, ${input.itemId}::text, ${day}::text)`,
        companyId: ctx.companyId,
        branchId,
        itemId: input.itemId,
        businessDay: day,
        priceFils: input.priceFils,
      })
      .onConflict((c) =>
        c
          .columns(['branchId', 'itemId', 'businessDay'])
          .doUpdateSet({ priceFils: input.priceFils as number }),
      )
      .execute()
  }
  await ctx.audit('catalog.day_price_set', {
    entity: 'item',
    entityId: input.itemId,
    details: { name: item.name, priceFils: input.priceFils },
  })
  await ctx.live('catalog')
  return { ok: true as const }
}
