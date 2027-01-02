import type { Ctx } from '../../../platform/context.ts'
import { invalid, notFound } from '../../../platform/errors.ts'
import { addMonths, monthRange } from '../domain/periods.ts'
import { accountIds, within } from './accounts.ts'
import { reverse, writeEntry } from './journal.ts'

/**
 * What a month used and no bill has said yet, such as rent or electricity. Each cost is booked on the month's last
 * day as owed, and taken back on the first of the next month, where the bill is recorded when it comes. No VAT is
 * claimed: there is no tax invoice yet. No items at all is the answer "nothing".
 */
export async function answerAccruals(
  ctx: Ctx,
  input: {
    month: string
    branchId: string | null
    items: { accountId: string; amountFils: number; note: string }[]
  },
): Promise<void> {
  within(ctx, 'ledger.manage', input.branchId)
  const { to } = monthRange(input.month)
  const next = monthRange(addMonths(input.month, 1)).from
  const ids = await accountIds(ctx)
  for (const item of input.items) {
    const account = await ctx.tx
      .selectFrom('ledger.account')
      .select('type')
      .where('id', '=', item.accountId)
      .executeTakeFirst()
    if (!account) throw notFound('Account')
    if (account.type !== 'expense') throw invalid('not_a_cost', 'Choose an account of costs')
    const entryId = await writeEntry(
      ctx,
      {
        sourceType: 'manual',
        sourceKey: ctx.newId(),
        date: to,
        memoKey: 'accrual',
        note: item.note,
        branchId: input.branchId,
        lines: [
          { accountId: item.accountId, fils: item.amountFils },
          { accountId: ids.accruals, fils: -item.amountFils },
        ],
      },
      true,
    )
    await reverse(ctx, entryId as string, next)
  }
  const fils = input.items.reduce((s, i) => s + i.amountFils, 0)
  await ctx.tx
    .insertInto('ledger.accrualAnswer')
    .values({
      id: ctx.newId(),
      companyId: ctx.companyId,
      month: input.month,
      fils,
      answeredBy: ctx.actor.id,
      answeredAt: ctx.now.toISOString(),
    })
    .execute()
  await ctx.audit('ledger.accruals_answered', { details: { month: input.month, fils } })
  await ctx.live('ledger', { branchId: null })
}
