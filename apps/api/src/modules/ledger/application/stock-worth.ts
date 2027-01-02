import { addDays, businessDay } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { listBranches } from '../../identity/index.ts'
import { consignmentOwed } from '../../purchasing/index.ts'
import { consignedUsedWorth, stockWorth } from '../../stock/index.ts'
import type { AccountKey } from '../domain/chart.ts'
import { consignmentAccrualDraft, stockWorthDraft } from '../domain/posting.ts'
import { accountIds } from './accounts.ts'
import { postDraft } from './journal.ts'

/** What each branch has in an account: debits less credits. */
async function byBranch(ctx: Ctx, key: AccountKey): Promise<Map<string | null, number>> {
  const accounts = await accountIds(ctx)
  const rows = await ctx.tx
    .selectFrom('ledger.line')
    .select((eb) => [
      'forBranchId',
      eb.fn.sum<string>('debitFils').as('debit'),
      eb.fn.sum<string>('creditFils').as('credit'),
    ])
    .where('accountId', '=', accounts[key])
    .groupBy('forBranchId')
    .execute()
  return new Map(rows.map((r) => [r.forBranchId, Number(r.debit) - Number(r.credit)]))
}

/**
 * Before the first guest: the books of yesterday say what the shelves are worth this morning, and what is owed for
 * consigned goods that were used and not yet billed.
 */
export async function matchStock(ctx: Ctx): Promise<void> {
  const inventory = await byBranch(ctx, 'inventory')
  // A liability: a credit balance, so the sum is below zero.
  const accrued = await byBranch(ctx, 'consignment_used')
  for (const branch of await listBranches(ctx)) {
    const here = ctx.inBranch(branch.id)
    const day = addDays(businessDay(ctx.now, branch.closingHour), -1)
    const owed = (await consignmentOwed(here)) + (accrued.get(branch.id) ?? 0)
    await postDraft(ctx, consignmentAccrualDraft({ branchId: branch.id, day, fils: owed }), {
      branchId: branch.id,
    })
    // Used goods of theirs are in the accrual, so they do not count against the shelves a second time.
    const worth = (await stockWorth(here)) + (await consignedUsedWorth(here))
    const fils = worth - (inventory.get(branch.id) ?? 0) - owed
    await postDraft(ctx, stockWorthDraft({ branchId: branch.id, day, fils }), { branchId: branch.id })
  }
}
