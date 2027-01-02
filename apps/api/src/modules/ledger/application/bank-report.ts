import type { BankReport } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { addMonths, monthOf, monthRange } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { balances, today } from './reports.ts'

/** The twelve months that have ended, each read from the books as the statements are. */
export async function bankReport(ctx: Ctx): Promise<BankReport> {
  within(ctx, 'ledger.view', null)
  const running = monthOf(await today(ctx))
  const months: BankReport['months'] = []
  for (let back = 12; back >= 1; back--) {
    const month = addMonths(running, -back)
    const { from, to } = monthRange(month)
    const moved = await balances(ctx, { from, to })
    const held = await balances(ctx, { to })
    months.push({
      month,
      incomeFils: moved.filter((b) => b.type === 'income').reduce((s, b) => s + b.credit - b.debit, 0),
      costFils: moved.filter((b) => b.type === 'expense').reduce((s, b) => s + b.debit - b.credit, 0),
      moneyFils: held.filter((b) => b.money).reduce((s, b) => s + b.debit - b.credit, 0),
    })
  }
  const loans = (await balances(ctx, {}))
    .filter((b) => b.code === '2700')
    .reduce((s, b) => s + b.credit - b.debit, 0)
  return {
    from: monthRange(addMonths(running, -12)).from,
    to: monthRange(addMonths(running, -1)).to,
    months,
    loansFils: loans,
  }
}
