import { addDays, businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listBranches } from '../../identity/index.ts'
import { stockWorth } from '../../stock/index.ts'
import { stockWorthDraft } from '../domain/posting.ts'
import { accountIds } from './accounts.ts'
import { postDraft } from './journal.ts'

/** Before the first guest: the books of yesterday say what the shelves are worth this morning. */
export async function matchStock(ctx: Ctx): Promise<void> {
  const { inventory } = await accountIds(ctx)
  const booked = await ctx.tx
    .selectFrom('ledger.line')
    .select((eb) => [
      'forBranchId',
      eb.fn.sum<string>('debitFils').as('debit'),
      eb.fn.sum<string>('creditFils').as('credit'),
    ])
    .where('accountId', '=', inventory)
    .groupBy('forBranchId')
    .execute()
  const bookedIn = new Map(booked.map((b) => [b.forBranchId, Number(b.debit) - Number(b.credit)]))
  for (const branch of await listBranches(ctx)) {
    const fils = (await stockWorth(ctx.inBranch(branch.id))) - (bookedIn.get(branch.id) ?? 0)
    const day = addDays(businessDay(ctx.now, branch.closingHour), -1)
    await postDraft(ctx, stockWorthDraft({ branchId: branch.id, day, fils }), { branchId: branch.id })
  }
}
