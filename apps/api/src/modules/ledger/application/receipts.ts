import type { Ctx } from '../../../platform/context.ts'
import { accountIds } from './accounts.ts'
import { writeEntry } from './journal.ts'

/** Where the other side of a settled amount lands. */
const SETTLED_BY = {
  bank: 'bank',
  cash: 'cash_other',
  // A credit note left the amount as owed back to the customer. Nothing was paid, so it cancels what they owed.
  credit_note: 'sales_clearing',
} as const

/**
 * Settles what a customer owes on account, outside any till: money into the bank or in cash, or a credit note set off
 * against it. sourceKey is the document being settled, so it is never booked twice.
 */
export async function receiveFromCustomer(
  ctx: Ctx,
  input: {
    sourceKey: string
    date: string
    amountFils: number
    into: keyof typeof SETTLED_BY
    party: string
    branchId: string | null
  },
): Promise<void> {
  const ids = await accountIds(ctx)
  await writeEntry(
    ctx,
    {
      sourceType: 'customer_receipt',
      sourceKey: input.sourceKey,
      date: input.date,
      memoKey: 'customer_receipt',
      memo: { party: input.party },
      branchId: input.branchId,
      lines: [
        { accountId: ids[SETTLED_BY[input.into]], fils: input.amountFils },
        { accountId: ids.house_receivable, fils: -input.amountFils },
      ],
    },
    true,
  )
}
