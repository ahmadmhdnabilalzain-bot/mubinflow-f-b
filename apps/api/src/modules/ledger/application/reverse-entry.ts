import type { Ctx } from '../../../platform/context.ts'
import { within } from './accounts.ts'
import { cancelExpense } from './expenses.ts'
import { reverse } from './journal.ts'

/** "Reverse this entry" in the journal. An expense's entry is reversed by cancelling the expense, VAT and all. */
export async function reverseEntry(ctx: Ctx, entryId: string, date: string, unmatch = false): Promise<void> {
  within(ctx, 'ledger.manage', null)
  const expense = await ctx.tx
    .selectFrom('ledger.expense')
    .select(['id', 'cancelled'])
    .where('entryId', '=', entryId)
    .executeTakeFirst()
  if (expense && !expense.cancelled) return cancelExpense(ctx, expense.id, date, unmatch)
  // A partner's statement must not go on counting money whose entry was undone.
  await ctx.tx
    .updateTable('ledger.partnerPayment')
    .set({ cancelled: true })
    .where('entryId', '=', entryId)
    .execute()
  await reverse(ctx, entryId, date, unmatch)
}
