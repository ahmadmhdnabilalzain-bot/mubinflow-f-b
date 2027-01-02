import { addDays } from '@mubinflow/core'
import type { Ctx } from '../../../platform/context.ts'
import { monthsFrom, nextMonth } from '../domain/partners.ts'
import { within } from './accounts.ts'
import { lockedThrough } from './journal.ts'
import { balances, today } from './reports.ts'

const lastDay = (month: string) => addDays(`${nextMonth(month)}-01`, -1)
const back = (month: string, months: number) => {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 - months
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`
}

/**
 * The books as a buyer is shown them: each finished month of the last three years, and what the business owned and owed
 * at the end of each of the three years. Totals only, so no guest, supplier or salary is named.
 */
export async function sealedBooks(ctx: Ctx) {
  within(ctx, 'ledger.view', null)
  const last = back((await today(ctx)).slice(0, 7), 1)
  const closed = await lockedThrough(ctx)
  const months = []
  for (const month of monthsFrom(back(last, 35), last)) {
    const list = await balances(ctx, { from: `${month}-01`, to: lastDay(month) })
    const sum = (test: (b: (typeof list)[number]) => boolean) =>
      list.filter(test).reduce((s, b) => s + b.credit - b.debit, 0)
    const salesFils = sum((b) => b.type === 'income')
    const foodFils = -sum((b) => b.type === 'expense' && b.group === 'food')
    const staffFils = -sum((b) => b.type === 'expense' && b.group === 'staff')
    const otherFils = -sum((b) => b.type === 'expense' && b.group !== 'food' && b.group !== 'staff')
    // Months before the first entry say nothing about the business.
    if (months.length === 0 && list.length === 0) continue
    months.push({
      month,
      salesFils,
      foodFils,
      staffFils,
      otherFils,
      profitFils: salesFils - foodFils - staffFils - otherFils,
      closed: closed !== null && closed >= lastDay(month),
    })
  }
  const statements = []
  for (const month of [back(last, 24), back(last, 12), last]) {
    const on = lastDay(month)
    const list = await balances(ctx, { to: on })
    const rows = list
      .filter((b) => b.type !== 'income' && b.type !== 'expense' && b.debit !== b.credit)
      .map((b) => ({
        name: b.name,
        nameAr: b.nameAr,
        type: b.type,
        fils: b.type === 'asset' ? b.debit - b.credit : b.credit - b.debit,
      }))
    if (rows.length === 0) continue
    const earned = list
      .filter((b) => b.type === 'income' || b.type === 'expense')
      .reduce((s, b) => s + b.credit - b.debit, 0)
    rows.push({
      name: 'Profit not yet carried over',
      nameAr: 'أرباح لم تُرحَّل بعد',
      type: 'equity',
      fils: earned,
    })
    statements.push({ on, rows })
  }
  return { months, balances: statements }
}
