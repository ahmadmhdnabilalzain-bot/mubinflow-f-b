import type { CorporateTax, ExportFormat } from '@mubinflow/contracts'
import type { Ctx } from '../../../platform/context.ts'
import { invalid } from '../../../platform/errors.ts'
import { corporateTax } from '../domain/corporate-tax.ts'
import { type ExportLine, exportCsv } from '../domain/export.ts'
import { financialYear, monthRange } from '../domain/periods.ts'
import { within } from './accounts.ts'
import { ledgerSettings } from './forecast.ts'
import { balances, profitNowFigures } from './reports.ts'

export async function corporateTaxPaper(ctx: Ctx, year: number, addBackFils: number): Promise<CorporateTax> {
  within(ctx, 'ledger.view', null)
  // The tax year is the company's financial year that ends in the asked calendar year.
  const month = String((await ledgerSettings(ctx)).yearEndMonth ?? 12).padStart(2, '0')
  const income = async (y: number) =>
    (await balances(ctx, financialYear(`${y}-${month}-01`, Number(month)))).filter(
      (b) => b.type === 'income' || b.type === 'expense',
    )
  const revenue = (list: Awaited<ReturnType<typeof income>>) =>
    list.filter((b) => b.type === 'income').reduce((s, b) => s + b.credit - b.debit, 0)
  const current = await income(year)
  let earlier = 0
  for (let y = 2023; y < year; y++) earlier = Math.max(earlier, revenue(await income(y)))
  return corporateTax({
    year,
    revenueFils: revenue(current),
    earlierRevenueFils: earlier,
    // Profit before corporate tax itself.
    profitFils: current.filter((b) => b.code !== '7100').reduce((s, b) => s + b.credit - b.debit, 0),
    addBackFils,
  })
}

const GROUPS = ['sales', 'food', 'staff', 'other'] as const

export async function budget(ctx: Ctx, month: string, branchId: string | undefined) {
  within(ctx, 'ledger.view', branchId)
  const actual = await profitNowFigures(ctx, { ...monthRange(month), branchId })
  const rows = await ctx.tx
    .selectFrom('ledger.budget')
    .select(['grp', 'amountFils'])
    .where('month', '=', month)
    .where((eb) => (branchId ? eb('branchId', '=', branchId) : eb('branchId', 'is', null)))
    .execute()
  const actuals = {
    sales: actual.salesFils,
    food: actual.foodFils,
    staff: actual.staffFils ?? 0,
    other: actual.otherFils ?? 0,
  }
  return GROUPS.map((group) => ({
    group,
    budgetFils: rows.find((r) => r.grp === group)?.amountFils ?? null,
    actualFils: actuals[group],
  }))
}

export async function saveBudget(
  ctx: Ctx,
  input: {
    month: string
    branchId: string | null
    rows: { group: (typeof GROUPS)[number]; amountFils: number | null }[]
  },
): Promise<void> {
  within(ctx, 'ledger.manage', input.branchId)
  for (const row of input.rows) {
    let remove = ctx.tx
      .deleteFrom('ledger.budget')
      .where('month', '=', input.month)
      .where('grp', '=', row.group)
    remove = input.branchId
      ? remove.where('branchId', '=', input.branchId)
      : remove.where('branchId', 'is', null)
    await remove.execute()
    if (row.amountFils === null) continue
    await ctx.tx
      .insertInto('ledger.budget')
      .values({
        id: ctx.newId(),
        companyId: ctx.companyId,
        branchId: input.branchId,
        month: input.month,
        grp: row.group,
        amountFils: row.amountFils,
      })
      .execute()
  }
  await ctx.audit('ledger.budget_saved', { details: { month: input.month } })
}

export async function exportJournal(
  ctx: Ctx,
  query: { from: string; to: string; format: ExportFormat },
): Promise<{ fileName: string; content: string; entries: number }> {
  // Taking the journal away changes nothing: whoever may read every branch's books may do it.
  within(ctx, 'ledger.view', null)
  if (query.to < query.from) throw invalid('bad_period', 'The period ends before it starts')
  const rows = await ctx.tx
    .selectFrom('ledger.line as l')
    .innerJoin('ledger.entry as e', 'e.id', 'l.entryId')
    .innerJoin('ledger.account as a', 'a.id', 'l.accountId')
    .select([
      'e.id',
      'e.date',
      'e.memoKey',
      'e.memo',
      'e.note',
      'a.code',
      'a.name',
      'l.debitFils',
      'l.creditFils',
    ])
    .where('e.date', '>=', query.from)
    .where('e.date', '<=', query.to)
    .orderBy('e.date')
    .orderBy('e.id')
    .orderBy('l.position')
    .execute()
  const numbers = new Map<string, number>()
  const lines: ExportLine[] = rows.map((r) => {
    if (!numbers.has(r.id)) numbers.set(r.id, numbers.size + 1)
    const memo = Object.values(r.memo as Record<string, unknown>).join(' ')
    return {
      entry: `J${numbers.get(r.id)}`,
      date: r.date,
      code: r.code,
      account: r.name,
      description: [r.memoKey.replaceAll('_', ' '), memo, r.note].filter(Boolean).join(' - '),
      debitFils: r.debitFils,
      creditFils: r.creditFils,
    }
  })
  await ctx.audit('ledger.exported', { details: { ...query, entries: numbers.size } })
  return {
    fileName: `journal-${query.format}-${query.from}-${query.to}.csv`,
    content: exportCsv(query.format, lines),
    entries: numbers.size,
  }
}
