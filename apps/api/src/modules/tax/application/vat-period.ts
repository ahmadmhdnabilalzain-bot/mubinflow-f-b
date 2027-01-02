import type { VatPeriod, VatPeriodInput } from '@mubinflow/contracts'
import { endedVatPeriod, localDate } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { ledgerSettings, saveFilingPeriod } from '../../ledger/index.ts'

/** How often the company files, and the period that has ended and is waiting to be filed. */
export async function vatPeriod(ctx: Ctx): Promise<VatPeriod> {
  const { vatPeriodMonths: months, vatFirstMonth: firstMonth } = await ledgerSettings(ctx)
  return { months, firstMonth, ...endedVatPeriod(localDate(ctx.now), months, firstMonth) }
}

export async function saveVatPeriod(ctx: Ctx, input: VatPeriodInput): Promise<VatPeriod> {
  await saveFilingPeriod(ctx, { vatPeriodMonths: input.months, vatFirstMonth: input.firstMonth })
  await ctx.live('tax', { branchId: null })
  return vatPeriod(ctx)
}
