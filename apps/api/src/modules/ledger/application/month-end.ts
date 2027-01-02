import type { MonthEnd } from '@mubinflow/contracts'
import { sql } from 'kysely'
import type { Ctx } from '../../../platform/context.ts'
import { addMonths, monthRange } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { answersOf } from './accruals.ts'
import { lockedThrough } from './journal.ts'
import { balances, today as businessToday } from './reports.ts'

type Step = MonthEnd['steps'][number]

/**
 * What is still missing before a month can be closed, each with the page where it is done. Everything is read from the
 * books and what this module keeps, so it is the same list for everyone.
 */
export async function monthEnd(ctx: Ctx, month: string): Promise<MonthEnd> {
  within(ctx, 'ledger.view', null)
  const { from, to } = monthRange(month)
  const today = await businessToday(ctx)
  const closedThrough = await lockedThrough(ctx)
  const totals = await balances(ctx, { to })
  /** Debit less credit of an account at the end of the month. */
  const held = (code: string) =>
    totals.filter((b) => b.code === code).reduce((s, b) => s + b.debit - b.credit, 0)
  const count = async (query: ReturnType<typeof sql<{ n: number; fils: number }>>) => {
    const { rows } = await query.execute(ctx.tx)
    return { count: Number(rows[0]?.n ?? 0), amountFils: Number(rows[0]?.fils ?? 0) }
  }
  const steps: Step[] = []
  const add = (key: Step['key'], done: boolean, extra: Partial<Step> = {}) =>
    steps.push({ key, done, count: 0, amountFils: 0, ...extra })

  const over = to < today
  add('over', over, { link: null })

  const unmatched = held('1240')
  add('sales_matched', unmatched === 0, { amountFils: unmatched, link: '/money/payments' })

  // Goods that arrived and wait for the paper.
  const grni = -held('2010')
  add('bills_in', grni === 0, { amountFils: grni, link: '/purchasing/bills' })

  // Rent, water and power, telephone: used in the month and billed later. Somebody has to say.
  const answers = (await answersOf(ctx, month)).filter((a) => a.counts)
  add('accruals', answers.length > 0, { amountFils: answers.reduce((s, a) => s + a.fils, 0), link: null })

  const unexplained = held('1260')
  add('cash_explained', unexplained === 0, { amountFils: unexplained, link: '/money/expenses' })

  const lines = await count(sql<{ n: number; fils: number }>`
    select count(*)::int as n, 0 as fils from ledger.bank_line where date between ${from}::date and ${to}::date`)
  const open = await count(sql<{ n: number; fils: number }>`
    select count(*)::int as n, coalesce(sum(amount_fils), 0)::bigint as fils
      from ledger.bank_line where date <= ${to}::date and matched_line_id is null`)
  const bankUsed = totals.some((b) => b.code === '1100')
  add('bank_imported', !bankUsed || lines.count > 0, { link: '/money/bank' })
  add('bank_matched', open.count === 0, { ...open, link: '/money/bank' })

  const cheques = await count(sql<{ n: number; fils: number }>`
    select count(*)::int as n, coalesce(sum(amount_fils), 0)::bigint as fils
      from ledger.cheque where status = 'pending' and date <= ${to}::date`)
  add('cheques_done', cheques.count === 0, { ...cheques, link: '/money/pay-suppliers' })

  const instalments = await count(sql<{ n: number; fils: number }>`
    select count(*)::int as n, coalesce(sum(principal_fils + interest_fils), 0)::bigint as fils
      from ledger.instalment where paid_on is null and due_date <= ${to}::date`)
  add('loans_paid', instalments.count === 0, { ...instalments, link: '/money/expenses' })

  // Only for companies that run their payroll here.
  const payrolls = await count(sql<{ n: number; fils: number }>`
    select count(*)::int as n, count(*) filter (where spread_from = ${from}::date)::bigint as fils
      from ledger.entry where source_type = 'payroll' and spread_from >= ${`${addMonths(month, -2)}-01`}::date`)
  add('payroll', payrolls.count === 0 || payrolls.amountFils > 0, { link: '/team/payroll' })

  const clearing = held('1200') + held('1210') + held('1220')
  // Money on the way is normal at a month's end: shown, never a reason to wait.
  add('payouts_waiting', true, { amountFils: clearing, link: '/money/payouts', info: true })

  const closed = !!closedThrough && closedThrough >= to
  return {
    month,
    from,
    to,
    steps,
    answeredBranches: answers.map((a) => a.branchId),
    closedThrough,
    closed,
    canClose: over && !closed && answers.length > 0,
  }
}
