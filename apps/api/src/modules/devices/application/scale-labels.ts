import { ScaleLabels } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'devices.scale_labels'

export const scaleLabels = (ctx: Ctx) => ctx.setting(KEY, ScaleLabels, { pricePrefixes: [] })

export async function saveScaleLabels(ctx: Ctx, input: ScaleLabels): Promise<ScaleLabels> {
  const value = { pricePrefixes: [...new Set(input.pricePrefixes)].sort() }
  await ctx.saveSetting(KEY, value)
  await ctx.audit('devices.scale_labels_saved', { details: value })
  await ctx.live('devices')
  return value
}
