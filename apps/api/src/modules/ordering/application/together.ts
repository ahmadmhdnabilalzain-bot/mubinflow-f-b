/**
 * Suggestions from what a branch really sells. Worked out once a day and kept, so that a till reads them at once.
 */
import { z } from 'zod'
import type { Ctx } from '../../../platform/context.ts'
import { boughtTogether } from '../domain/together.ts'
import { DELIVERY_FEE_ITEM } from './guest/send.ts'

const KEY = 'ordering.bought_together'
const Learned = z.record(z.string(), z.array(z.string()))
/** Long enough to have something to go by, short enough to follow the menu and the season. */
const DAYS = 90

export async function learnBoughtTogether(ctx: Ctx): Promise<void> {
  const rows = await ctx.tx
    .selectFrom('ordering.orderLine as l')
    .innerJoin('ordering.guestOrder as o', 'o.id', 'l.orderId')
    .select(['l.orderId', 'l.menuItemId'])
    .where('o.branchId', '=', ctx.branch)
    .where('o.practice', '=', false)
    .where('o.openedAt', '>=', new Date(ctx.now.getTime() - DAYS * 86_400_000).toISOString())
    .where('l.state', '=', 'sent')
    .where('l.menuItemId', '<>', DELIVERY_FEE_ITEM)
    .execute()
  const orders = [...Map.groupBy(rows, (r) => r.orderId).values()].map((lines) =>
    lines.map((l) => l.menuItemId),
  )
  await ctx.saveSetting(KEY, boughtTogether(orders), ctx.branch)
}

export const boughtTogetherHere = async (ctx: Ctx): Promise<{ items: Record<string, string[]> }> => ({
  items: await ctx.setting(KEY, Learned, {}),
})
