import { TaxChoices } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'

const KEY = 'tax.choices'

/**
 * What the research leaves open and each business decides with its accountant. Until it answers, nothing changes in
 * how bills are taxed.
 */
export const taxChoices = (ctx: Ctx): Promise<TaxChoices> =>
  ctx.setting(KEY, TaxChoices, {
    staffMealVat: 'unasked',
    depositInvoice: 'unasked',
    compositeSupply: 'unasked',
  })

export async function saveTaxChoices(ctx: Ctx, input: TaxChoices): Promise<TaxChoices> {
  await ctx.saveSetting(KEY, input, null)
  await ctx.audit('tax.choices_saved', { details: { ...input } })
  await ctx.live('tax', { branchId: null })
  return input
}
