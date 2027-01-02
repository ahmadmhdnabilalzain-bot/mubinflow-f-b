import { daysBetween } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { addedTipsFor, billRefundsFor } from '../../payments/index.ts'
import { saleCostsFor } from '../../stock/index.ts'
import { documentsFor } from '../../tax/index.ts'
import { recordAddedTips, recordCosts, recordCreditNote, recordInvoice, recordRefunds } from './facts.ts'

/** One run is one transaction: longer periods are worked out a quarter at a time. */
const MOST_DAYS = 92

const TABLES = ['insights.saleLine', 'insights.sale', 'insights.tender', 'insights.cost'] as const

/**
 * Works the sales figures out again from the invoices, credit notes, stock costs and refunds. The record of voids,
 * bill prints, discounts and drawer counts is not derived from anything and stays as it is.
 */
export async function rebuild(ctx: Ctx, range: { from: string; to: string }): Promise<{ documents: number }> {
  if (range.to < range.from) throw invalid('bad_period', 'The period ends before it starts')
  if (daysBetween(range.from, range.to) >= MOST_DAYS) {
    throw invalid('period_too_long', 'Choose at most three months at a time')
  }
  await ctx.lock('insights.rebuild')
  for (const table of TABLES) {
    await ctx.tx
      .deleteFrom(table)
      .where('businessDay', '>=', range.from)
      .where('businessDay', '<=', range.to)
      .execute()
  }
  const { invoices, creditNotes } = await documentsFor(ctx, { days: range })
  const { costs, returns } = await saleCostsFor(ctx, { days: range })
  await recordCosts(ctx, costs, returns)
  for (const invoice of invoices) await recordInvoice(ctx, invoice)
  for (const { note, staffId } of creditNotes) await recordCreditNote(ctx, note, staffId)
  await recordRefunds(ctx, await billRefundsFor(ctx, { days: range }))
  await recordAddedTips(ctx, await addedTipsFor(ctx, { days: range }))
  await ctx.audit('insights.rebuilt', {
    details: { from: range.from, to: range.to, documents: invoices.length + creditNotes.length },
  })
  return { documents: invoices.length + creditNotes.length }
}
