import { InsightFees } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'insights.fees'

/** What selling costs on top of ingredients. Zero until the owner enters their own contracts' rates. */
export const readFees = (ctx: Ctx): Promise<InsightFees> =>
  ctx.setting(KEY, InsightFees, { aggregatorBp: 0, cardBp: 0 })

export async function saveFees(ctx: Ctx, fees: InsightFees): Promise<void> {
  await ctx.saveSetting(KEY, fees, null)
  await ctx.audit('insights.fees_saved', { details: { ...fees } })
}
